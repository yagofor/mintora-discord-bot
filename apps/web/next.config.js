/**
 * The panel runs on the same Node.js process model as the bot: workspace
 * packages (core services, db, i18n…) read files relative to their own
 * location, so they are loaded natively instead of being bundled.
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Do not write AGENTS.md into the app on `next dev`.
  agentRules: false,
  serverExternalPackages: [
    '@mintora/config',
    '@mintora/core',
    '@mintora/db',
    '@mintora/discord-ui',
    '@mintora/i18n',
    'pg',
    'drizzle-orm',
    'discord.js',
    '@napi-rs/canvas',
    'pino',
  ],
  experimental: {
    serverActions: { bodySizeLimit: '1mb' },
  },
};

export default nextConfig;
