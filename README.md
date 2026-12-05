# Mintora · Mint (Ⓜ)

[![CI](https://github.com/yagofor/mintora-discord-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/yagofor/mintora-discord-bot/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

_[Türkçe](README.tr.md)_

A global Discord economy bot built around a **limited money supply**. Every coin lives in a
double-entry ledger, prices follow a real CPI, and a central bank sets interest rates. Staff
can print money, but printing has visible, measurable costs.

**Add it to your server:** the official bot runs at
[mintora.yagofor.space](https://mintora.yagofor.space). This repository is its complete
source code, and you can run your own instance too.

- **Real economy:** treasury health, CPI and inflation, Taylor-style policy rate, a
  confidence index, the economy "weather", progressive taxes plus VAT, and wealth and
  property taxes. Players can follow it all in `/economy`, which teaches every concept with
  a _What does this mean?_ button.
- **Careers and production:** 10 jobs, each with its own interactive mini-game, tools, a
  city market with real supply and demand, about 40 recipes, global city contracts,
  adventures, idle businesses and real estate.
- **Finance:** bank with term deposits, loans with credit scores, insurance, a 12-company
  stock exchange (limit/stop orders, dividends, IPOs, circuit breakers) and gold.
- **Casino:** coin flip, dice, slots with a progressive jackpot, roulette, blackjack, mines,
  higher/lower, crash, horse races, PvP duels, the weekly lottery and scratch cards. Every
  game is provably fair, and players can set personal loss limits.
- **Progression:** global levels and prestige, daily and weekly quests, 60+ tiered
  achievements, a 30-day season pass, server and global leaderboards, streaks and referrals.
- **Shop and assets:** consumables, upgrades, cosmetics, numbered collectibles, crates,
  pets, daily deals, a black market, an auction house and player trades.
- **Self-managing support server:** setup, verification, role sync, tickets, AutoMod and
  raid protection, live leaderboard and news channels, plus automatic giveaways and live
  events.
- **Moderation:** bot bans with a DM that gives the reason, plus appeals.
- **Web panel:** Discord login with RBAC, a live dashboard, user and transaction tools,
  mint/burn with impact preview, every setting, and an audit log.
- **7 languages:** English, Türkçe, Deutsch, Español, Français, Português (BR) and Русский,
  including slash command names. Every screen uses **Components V2** with a custom set of
  340 emojis.

## Running your own instance

Your instance needs its own Discord application, its own name and artwork (see
[TRADEMARKS.md](TRADEMARKS.md)) and its own legal pages (see
[docs/DEPLOY.md](docs/DEPLOY.md#legal-pages)).

```bash
cp .env.example .env
```

Fill in the Discord credentials, then:

```bash
docker compose up -d --build
```

```bash
pnpm commands:deploy
```

For the full setup, see [docs/DEPLOY.md](docs/DEPLOY.md).

## Documentation

- [docs/DEPLOY.md](docs/DEPLOY.md): Discord application, environment, Docker, migrations,
  commands, emojis.
- [docs/ECONOMY.md](docs/ECONOMY.md): money supply, CPI, interest, taxes, sinks and faucets,
  the simulator.
- [docs/ADMIN.md](docs/ADMIN.md): staff roles, `/admin` commands, the web panel, emoji sync.

## Repository layout

```
apps/bot             Discord gateway + shards: commands, components, support server events
apps/worker          the single scheduler process (monetary tick, interest, taxes, events…)
apps/web             Next.js staff panel + public pages
packages/core        all domain services (ledger, monetary policy, jobs, market, stocks, casino…)
packages/db          Drizzle schema, migrations
packages/i18n        locale files and Discord command localizations
packages/discord-ui  Components V2 kit, canvas renderers, custom emojis, REST notifier
packages/config      environment schema and branding
scripts/simulate.js  economy simulator
```

## Development

```bash
pnpm install
```

```bash
pnpm db:local && pnpm db:migrate && pnpm db:seed
```

```bash
pnpm dev
```

```bash
pnpm lint && pnpm test
```

Stack: Node.js 22 (ESM, no build step), discord.js 14, PostgreSQL 16 with Drizzle,
Next.js 16 with Tailwind 4, Vitest and Biome.

The in-game currency has no real-world value. It can't be bought, sold or exchanged for
money.

## Contributing

Bug reports, translations and pull requests are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).

Found a security problem? Please don't open an issue; follow [SECURITY.md](SECURITY.md).

## License

Copyright © 2026 YaGo and the Mintora contributors.

Mintora is free software: you can redistribute it and/or modify it under the terms of the
[GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a
public bot or website, the AGPL requires you to offer its source code to your users.

The Mintora name and logo are not covered by this license; see [TRADEMARKS.md](TRADEMARKS.md).
The emoji set includes artwork from Microsoft's Fluent Emoji (MIT), see
[EMOJI-NOTICE.md](packages/discord-ui/assets/EMOJI-NOTICE.md).
