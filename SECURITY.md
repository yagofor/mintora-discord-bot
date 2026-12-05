# Security policy

Mintora runs a live economy that every player shares, so security reports are taken
seriously. Thank you for reporting responsibly.

## Supported versions

Only the latest code on the `main` branch and the official instance
([mintora.yagofor.space](https://mintora.yagofor.space)) receive security fixes.

## How to report a vulnerability

**Please do not report security problems in public issues, pull requests, discussions or
the support server.**

Report them privately through GitHub:
**[Report a vulnerability](https://github.com/yagofor/mintora-discord-bot/security/advisories/new)**
(the _Security_ tab → _Report a vulnerability_).

Please include:

- what the problem is and what an attacker could do with it;
- the steps to reproduce it (a local instance with `pnpm db:demo` is ideal);
- the commit or version you tested.

You can expect a first answer within 7 days. We will keep you updated while we work on a
fix and, if you want, credit you in the advisory once the fix is released.

## What we are most interested in

- Creating, duplicating or destroying money outside the ledger, or making the ledger
  unbalanced.
- Predicting or influencing casino results (see `/fair`).
- Getting around cooldowns, limits or bans in a way that gives an economic advantage.
- Getting into the web panel or doing more there than your staff role allows.
- Running `/admin` actions without the required role.
- Leaking tokens, secrets or other players' private data.

## Out of scope

- Problems in a self-hosted instance that come from its own configuration, for example
  `PANEL_DEV_LOGIN=true` in production or a weak `PANEL_SESSION_SECRET`.
- Denial of service, spam and social engineering.
- Bugs in Discord itself.

## Rules for testing

- Test on your own instance whenever you can.
- On the official instance, do only what is needed to show the problem. Do not affect other
  players' balances or items.
- Do not use an exploit for your own gain. Money or items gained through a bug may be
  removed.
