import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

function findRoot(start) {
  let dir = start;
  for (let i = 0; i < 10; i++) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

/** Absolute path of the monorepo root. */
export const ROOT_DIR = findRoot(dirname(fileURLToPath(import.meta.url)));

if (!process.env.MINTORA_NO_DOTENV) {
  dotenv.config({ path: join(ROOT_DIR, '.env'), quiet: true });
}

const csv = (fallback = '') =>
  z
    .string()
    .default(fallback)
    .transform((value) =>
      value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
    );

const bool = (fallback = false) =>
  z
    .union([z.boolean(), z.string()])
    .default(fallback)
    .transform((value) => value === true || value === 'true' || value === '1' || value === 'yes');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.string().default('info'),

  DISCORD_TOKEN: z.string().default(''),
  DISCORD_CLIENT_ID: z.string().default(''),
  DISCORD_CLIENT_SECRET: z.string().default(''),

  SUPPORT_GUILD_ID: z.string().default(''),
  SUPPORT_INVITE_URL: z.string().default(''),
  /** Public contact address shown in the Terms of Service and Privacy Policy (optional). */
  CONTACT_EMAIL: z.string().default(''),
  SUPPORT_LOCALES: csv('en,tr'),
  SUPPORT_AUTO_SETUP: bool(false),
  /** Answer questions when the bot is mentioned (needs the Guild Messages intent; no privileged intent). */
  ASSISTANT_ENABLED: bool(true),
  /** Show "website" buttons in the bot (/help, /botinfo). Off until the public site is ready. */
  WEB_LINKS_ENABLED: bool(false),
  OWNER_IDS: csv(''),

  DATABASE_URL: z.string().default('postgres://postgres:postgres@localhost:5432/mintora'),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),

  SHARD_COUNT: z.string().default('auto'),

  BOT_NAME: z.string().default('Mintora'),
  CURRENCY_NAME: z.string().default('Mint'),
  CURRENCY_SYMBOL: z.string().default('Ⓜ'),
  CURRENCY_EMOJI: z.string().default(''),
  BRAND_COLOR: z.string().default('#3EB489'),
  GENESIS_SUPPLY: z.coerce.bigint().default(10_000_000_000n),
  DEFAULT_LOCALE: z.string().default('en'),
  TIMEZONE: z.string().default('Europe/Istanbul'),

  PANEL_URL: z.string().default('http://localhost:3000'),
  PANEL_SESSION_SECRET: z.string().default(''),
  PANEL_DEV_LOGIN: bool(false),

  /** Upload the custom emoji set as application emojis when the bot starts. */
  EMOJI_SYNC: bool(true),

  /** top.gg webhook secret: the v1 `whs_…` signing secret (or the legacy v0 Authorization value). */
  TOPGG_WEBHOOK_SECRET: z.string().default(''),
  /** top.gg v1 project token, used to post the server count (Bearer). */
  TOPGG_TOKEN: z.string().default(''),
});

let cached;

/**
 * Validated environment. Values are parsed lazily on first access so that
 * tools (tests, the panel build) can import the config without a full .env.
 * @returns {z.infer<typeof schema>}
 */
export function getEnv() {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`);
      throw new Error(`Invalid environment configuration:\n${issues.join('\n')}`);
    }
    cached = Object.freeze(parsed.data);
  }
  return cached;
}

/** Proxy so callers can write `env.DISCORD_TOKEN` while keeping lazy parsing. */
export const env = new Proxy(
  {},
  {
    get(_target, key) {
      return getEnv()[key];
    },
  },
);

/**
 * Throws a readable error when one of the given variables is empty.
 * @param {...string} keys
 */
export function requireEnv(...keys) {
  const current = getEnv();
  const missing = keys.filter((key) => {
    const value = current[key];
    return value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
  });
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')} (see .env.example)`);
  }
}

/** Resets the cached env (tests only). */
export function resetEnvCache() {
  cached = undefined;
}

let version;
/** Version string from the root package.json. */
export function getVersion() {
  if (!version) {
    try {
      version = JSON.parse(readFileSync(join(ROOT_DIR, 'package.json'), 'utf8')).version ?? '1.0.0';
    } catch {
      version = '1.0.0';
    }
  }
  return version;
}
