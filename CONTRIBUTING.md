# Contributing to Mintora

Thanks for taking the time to help! This guide explains how to set up the project, what we
expect from a change and how pull requests are reviewed.

By taking part in this project you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Found a bug?** Open an issue with the _Bug report_ template.
- **Found a security problem** (for example a way to create money, predict a casino game or
  get into the web panel)? **Do not open an issue.** Follow [SECURITY.md](SECURITY.md).
- **Want to add a feature or change the economy?** Open an issue first and describe the idea.
  Economy changes affect every player, so it is better to agree on the direction before you
  spend time on the code.
- Small fixes (typos, translations, obvious bugs) can go straight to a pull request.

## Development setup

You need Node.js ≥ 22.12 (see `.nvmrc`), pnpm 10 (`corepack enable`) and either Docker or a
local PostgreSQL 16.

```bash
pnpm install
```

```bash
cp .env.example .env
```

```bash
pnpm db:local && pnpm db:migrate && pnpm db:seed
```

```bash
pnpm db:demo
```

```bash
pnpm dev
```

- `pnpm db:local` starts a local Postgres with the `mintora` and `mintora_test` databases.
- `pnpm db:demo` fills the database with demo players and history.
- Create **your own Discord application** for testing (see [docs/DEPLOY.md](docs/DEPLOY.md)).
  Never use the token of a bot that runs in public.
- `pnpm check:bot` loads every command without a Discord token and prints translation
  coverage, which is handy when you only work on code.

## Making a change

- Branch from `main` and keep each pull request focused on one thing.
- **Code style:** plain JavaScript (ESM, no build step), formatted by Biome. Run
  `pnpm format` before you commit.
- **Tests:** run `pnpm lint && pnpm test`. Add or update tests for the behaviour you change.
  Database tests use the `mintora_test` database.
- **Text and translations:** every user-facing string lives in `packages/i18n/locales`.
  Add new keys to `en` at least (English is the fallback). Translations into the other six
  languages are welcome but not required.
- **Economy changes:** run the simulator before and after your change
  (`pnpm sim --agents 300 --days 30`) and paste both results into the pull request. See
  [docs/ECONOMY.md](docs/ECONOMY.md).
- **Database changes:** edit the schema in `packages/db/src/schema` and run
  `pnpm db:generate` to create a migration. Never edit a migration that is already merged.
- **Commit messages** follow [Conventional Commits](https://www.conventionalcommits.org/):
  `feat: …`, `fix: …`, `docs: …`, `chore: …`.

## Pull requests

1. Fill in the pull request template.
2. Make sure CI is green (lint, tests, emoji render test, command check, web build).
3. Add screenshots for changes to Discord screens or the web panel.
4. A maintainer reviews the change. Small follow-up commits are fine; they are squashed on
   merge.

## License of contributions

Mintora is licensed under the [GNU Affero General Public License v3.0](LICENSE). By
submitting a contribution you confirm that you wrote it (or have the right to submit it) and
that it may be distributed under that license.
