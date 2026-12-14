# Deploying Mintora

Mintora runs as four pieces: **PostgreSQL 16**, the **bot** (gateway + shards), the
**worker** (all scheduled jobs; exactly one instance) and the **web** panel (Next.js). They
share one database and talk to each other through Postgres `LISTEN/NOTIFY`, so no Redis is
needed.

## 1. Create the Discord application

1. Go to <https://discord.com/developers/applications> → **New Application**.
2. **Bot** tab:
   - Reset the token and copy it into `DISCORD_TOKEN`.
   - Enable the **Server Members Intent**. The support server uses it for the welcome flow,
     role sync and raid detection.
   - Leave the **Message Content** and **Presence** intents off. The bot does not read
     message content; the text of a mention reaches it without that intent.
3. **General Information:** copy the **Application ID** into `DISCORD_CLIENT_ID`. Leave
   **Interactions Endpoint URL** empty: the bot uses the Gateway, and slash commands stop
   reaching it when that field is set. Fill in the Terms of Service and Privacy Policy URLs
   (`${PANEL_URL}/terms` and `${PANEL_URL}/privacy`); Discord asks for them when the bot
   is verified.
4. **OAuth2** tab: copy the **Client Secret** into `DISCORD_CLIENT_SECRET`, then add the
   redirect URL `${PANEL_URL}/api/auth/callback`, for example
   `https://panel.example.com/api/auth/callback`.
5. Invite the bot with the scopes `bot` and `applications.commands`.
   - Normal servers only need the default permissions. The website and `/botinfo` build the
     invite link for you (`inviteUrl()` in `packages/config/src/brand.js`) with permissions
     `277025770496`: View Channels, Send Messages, Send Messages in Threads, Embed Links,
     Attach Files, Read Message History, Use External Emojis and Use Application Commands.
     Attach Files is required because charts and cards are sent as images. Use the same
     permissions under **Installation → Default Install Settings**.
   - The **support server** needs _Manage Channels_, _Manage Roles_, _Manage Server_ (for
     AutoMod and the verification level), _Manage Threads_ and _Send Messages_.

## 2. Configure `.env`

```bash
cp .env.example .env
```

Required: `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `OWNER_IDS`
(your Discord user id), `SUPPORT_GUILD_ID`, `PANEL_URL`, and `PANEL_SESSION_SECRET`
(generate it with `openssl rand -hex 32`). Everything else has sensible defaults:

- the bot and currency names (`BOT_NAME`, `CURRENCY_NAME`, `CURRENCY_SYMBOL`);
- `GENESIS_SUPPLY`;
- `TIMEZONE`;
- `SUPPORT_LOCALES`;
- `EMOJI_SYNC`.

Never commit `.env`. Keep `PANEL_DEV_LOGIN=false` in production.

## 3a. Run with Docker Compose (recommended)

```bash
docker compose up -d --build
```

- `postgres` stores its data in the `pgdata` volume.
- `migrate` runs once: `pnpm db:migrate && pnpm db:seed`. The seed is idempotent; it mints
  the genesis supply and loads items, companies and settings on the first run only.
- `bot`, `worker` and `web` start after the migration. The panel listens on port 3000.
  Put it behind a TLS reverse proxy (Caddy, nginx) on `PANEL_URL`.

Set `POSTGRES_PASSWORD` in your shell or in a compose `.env` to change the database
password. To use an external Postgres (Supabase, Neon…), remove the `postgres` service and
point `DATABASE_URL` at it.

## 3b. Run without Docker

You need Node.js ≥ 22.12, pnpm 10 and PostgreSQL 16.

```bash
pnpm install
```

```bash
pnpm db:migrate && pnpm db:seed
```

```bash
pnpm build:web
```

Run each of these with a process manager (systemd, pm2):

```bash
pnpm start:bot
```

```bash
pnpm start:worker
```

```bash
pnpm start:web
```

Run exactly **one** worker. A Postgres advisory lock makes a second worker exit. The bot
shards itself (`SHARD_COUNT=auto`).

## 4. Register the slash commands

```bash
pnpm commands:deploy
```

- This registers the global commands, localized in seven languages. Staff work happens in
  the web panel; there are no staff slash commands.
- `--dry` only validates the payloads.
- `--guild <id>` registers the global set in one server instantly, which is handy for
  testing. Global commands can take a while to appear everywhere.

Re-run it whenever commands or their translations change.

## 5. Custom emojis

With `EMOJI_SYNC=true`, the bot uploads the 340 Mintora emojis as application emojis in the
background on its first start. You can also run `pnpm emojis:sync` once by hand. Screens use
Unicode emojis until the upload is done.

If this Discord application already has Mintora emojis from an earlier install (another
database), run `pnpm emojis:sync -- --force` once so the old artwork is replaced.

Set the bot's profile picture and banner in the Developer Portal (Bot tab) from
`packages/discord-ui/assets/brand/avatar.png` and `banner.png`.

## 6. Set up the support server

1. Make sure `SUPPORT_GUILD_ID` is set and the bot has the permissions above.
2. Set `SUPPORT_AUTO_SETUP=true` and start the bot. On every start it creates or reuses the channels,
   roles and permanent panels (rules + verification, roles, tickets, command guide) and
   never deletes anything. Re-running it also brings existing channels, categories and
   roles in line with the template (names, topics, order), so a server set up with an
   older version picks up the current design.
   - The server is global: shared channels use the first `SUPPORT_LOCALES` language
     (English recommended), the **Global lounges** category has one channel per language
     (visible to that language role), verifying gives members the language role of their
     Discord client, and every panel and news post has a "read in another language" menu.
3. The same start installs (or refreshes) the native AutoMod rules: slurs, spam, mention
   spam and invites.
4. Check the result on the panel's **Support** page.

## 7. Local development

```bash
pnpm db:local
```

This starts a local Postgres 16 with the `mintora` and `mintora_test` databases. Then:

```bash
pnpm db:migrate && pnpm db:seed
```

```bash
pnpm db:demo
```

`pnpm db:demo` fills the database with demo players, payments and history; it refuses to
run in production. After that:

- `pnpm dev` starts the bot, the worker and the panel with file watching.
- `pnpm check:bot` loads every command without a token and prints translation coverage.
- `pnpm lint && pnpm test` runs Biome and Vitest; DB tests use `mintora_test`.
- `pnpm test:emojis` renders every screen with the full custom emoji set.
- `pnpm sim --agents 300 --days 30` runs the economy simulator in a separate `mintora_sim`
  database.

## Legal pages

The website serves `/terms` and `/privacy` from `apps/web/lib/legal.js` (English and
Turkish). The text describes the **official instance**: who runs it, where its data is
hosted, which law applies, and what the code collects today:

- no Message Content intent;
- the panel login uses only the OAuth2 `identify` scope and is for staff only;
- command and error logs are kept for 30 days;
- no analytics or ads.

If you run your own instance, you are its operator. Rewrite these pages for your situation
(operator, hosting location, governing law, contact) and set `CONTACT_EMAIL` and
`SUPPORT_INVITE_URL`. Whenever data collection, retention or intents change, update the
text and `LEGAL_UPDATED` in the same file.

## Updating

```bash
git pull && docker compose up -d --build
```

The `migrate` service applies new migrations before the apps restart. Then run
`pnpm commands:deploy` if commands changed.

## Backups

Everything lives in Postgres. Back it up regularly:

```bash
docker compose exec postgres pg_dump -U postgres mintora > backup.sql
```
