# Running Mintora: staff guide

## Staff roles

Owners are the Discord IDs in `OWNER_IDS` and have every right. Other staff are managed
on the panel's **Staff** page.

| Role        | Permissions                                                         |
| ----------- | ------------------------------------------------------------------- |
| `owner`     | everything, including managing staff                                |
| `admin`     | everything except `staff.manage`                                    |
| `economist` | users.view, economy.view/mint/settings, market, casino, items, logs |
| `moderator` | users.view/ban, logs, support, events, economy.view                 |
| `support`   | users.view, logs, support, economy.view                             |
| `viewer`    | users.view, economy.view, logs.view                                 |

Every staff action, in Discord or in the panel, is written to the append-only audit log
(**Logs → Audit**).

## Staff tools

Every staff action runs in the web panel; the bot has no staff slash commands. Bans and
unbans (with a DM, case number and **Appeal** button), freezing, printing and burning
money, the server blacklist, maintenance mode, live events, giveaways and staff roles all
live on the panel pages below. The support server's channels, roles, panels and AutoMod
rules are created or refreshed every time the bot starts with `SUPPORT_AUTO_SETUP=true`.

Automatic giveaways and events run without staff. The worker plans them during active
hours in `TIMEZONE`.

## Web panel

Open `PANEL_URL`, then log in with Discord (OAuth2 `identify`). Only staff can enter.
`PANEL_DEV_LOGIN=true` adds a password-less login as the first owner; it only works in
development.

| Page                    | Contents                                                                                                                                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard               | KPIs, supply/CPI/volume charts, casino P&L, shard status, live feed (SSE)                                                                                                                                                           |
| Economy                 | Mint/burn with impact preview, pending stimulus proposals, rates and multipliers                                                                                                                                                    |
| Users                   | Search; detail tabs for balance, transactions, inventory, portfolio, loans, property, level and quests, logs and moderation. Actions: ban/unban, balance adjustment through the treasury, give/take items, reset cooldowns, freeze. |
| Transactions            | Filterable ledger explorer, CSV export (formula-injection safe), reversal                                                                                                                                                           |
| Market / Casino / Items | Prices and depth, RTP and limits, item catalogue edits                                                                                                                                                                              |
| Events                  | Running and planned events and giveaways                                                                                                                                                                                            |
| Support                 | Support server mapping and status                                                                                                                                                                                                   |
| Guilds                  | Servers and the blacklist                                                                                                                                                                                                           |
| Moderation              | Bans and the appeal queue                                                                                                                                                                                                           |
| Staff                   | Roles                                                                                                                                                                                                                               |
| Logs                    | Commands, audit, errors, security flags (e.g. alt-account funnels)                                                                                                                                                                  |
| Settings                | Maintenance, feature flags, every economy setting, announcements, translation coverage                                                                                                                                              |

The panel is available in English and Turkish.

## Custom emojis

Mintora ships 340 custom emojis (`packages/discord-ui/assets/emojis`) in the "Mint" style:
full-colour art without tiles, legible at Discord's 22 px inline size on dark and light
themes. Objects come from Fluent Emoji (MIT, see `assets/EMOJI-NOTICE.md`); system symbols,
the Mint coin, status orbs, card suits, flags and progress bars are original artwork
(`scripts/emojis/art.js`). The same script renders the brand assets in
`packages/discord-ui/assets/brand` (coin logo, bot avatar, profile banner) and the panel
favicons.

- When the bot starts (`EMOJI_SYNC=true`), it uploads missing emojis as **application
  emojis** named `m_<name>` and stores their ids in `world_state.emojis`.
- The bot, the worker and the panel pick the ids up automatically.
- Until the upload finishes, every screen falls back to Unicode emojis.
- `pnpm emojis:sync` uploads them manually. Add `-- --force` to replace every `m_` emoji
  even when this database has no record of it (for example after moving to a new server
  while the Discord application still holds an older artwork set).
- `pnpm emojis:generate` re-renders the PNGs after you edit
  `packages/discord-ui/scripts/emojis/set.js`.

## Routine checks

- **Logs → Errors** and the support server's status channel. A ledger mismatch posts a 🚨
  alert there.
- Monitor the treasury reserve on the dashboard. Below the critical reserve, a stimulus
  proposal shows up on the Economy page.
- Simulate before you change economy defaults: `pnpm sim` (see [ECONOMY.md](ECONOMY.md)).
- `pnpm --filter @mintora/worker jobs` lists the scheduled jobs.
  `pnpm --filter @mintora/worker run-job <name>` runs one now.

## Releases and the #changelog channel

Release notes live in `CHANGELOG.md` (English) and `CHANGELOG.<locale>.md`
(translations, e.g. `CHANGELOG.tr.md`). Each release is a `## <version> - <date>`
section. To announce a release:

1. bump `version` in the root `package.json`,
2. add the matching section to the changelog files,
3. deploy.

Within the hour the worker posts the section to #changelog with a
"read in my language" menu (missing translations fall back to English).

## Ask the bot (assistant)

Members can mention the bot (or DM it) with a question: _"@Mintora how do I
sell wheat?"_, _"@Mintora enflasyon nedir?"_. Answers come from a local index of
commands, help topics, items, recipes, jobs, businesses, properties, pets,
companies and casino games in all seven languages, plus live numbers (market
and share prices, the economy). No AI service is used and a lookup takes a few
milliseconds. It needs the non-privileged _Guild Messages_ intent; turn it off
with `ASSISTANT_ENABLED=false`.

## Website links

`WEB_LINKS_ENABLED=false` (default) hides every "website" button in the bot.
The public pages (`/`, `/markets`, `/leaderboard`) keep working; set it to
`true` once the site should be promoted.
