# Mintora economy

Mintora's currency (default **Mint, Ⓜ**) has a **limited supply**. Coins are never created
out of thin air: every coin sits in exactly one account, and every movement is a
double-entry ledger posting. This document explains the moving parts. All numbers are the
defaults from `packages/core/src/settings/defaults.js`. Staff can change them in the panel
(**Settings**); changes apply instantly through Postgres `NOTIFY`.

## Accounts and the ledger

| Account                                 | Purpose                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `wallet` (per user)                     | Spending money. Can be stolen by `/rob`.                                                                  |
| `bank` (per user)                       | Safe from thieves, earns daily interest, limited capacity.                                                |
| `treasury`                              | The central bank. Pays wages, rewards, interest and NPC purchases. Receives taxes, shop revenue and fees. |
| `casino`, `lottery`, `events`, `market` | Budgets of those systems.                                                                                 |
| `escrow`                                | Bets in progress, open stock orders, IPO subscriptions, auctions and trades.                              |

- Every movement goes through `post()` in `packages/core/src/ledger/index.js` inside one
  database transaction. Accounts are updated in id order with `balance >= amount` guards,
  so there are no negative balances and no deadlocks between postings.
- Every user action carries an idempotency key (the Discord interaction id), so a
  double click can't pay twice.
- **Invariant:** Σ all balances = total supply, and escrow = open obligations. The worker
  audits this every hour (`ledger-audit`) and alerts staff in the status channel if it
  ever breaks.

## Supply: genesis, printing, burning

- **Genesis:** `GENESIS_SUPPLY` (default 10 billion) is minted into the treasury once, on
  the first seed.
- **Printing** (`/admin economy mint` or the panel) needs the `economy.mint` permission. It
  always shows a preview first: projected CPI, interest rate, confidence and gold price.
  The costs are real:
  - an immediate price jump (`mintShockAlpha` × supply growth);
  - wages follow prices only with a delay;
  - savings lose purchasing power;
  - confidence drops (stocks fall, gold rises);
  - the central bank raises rates;
  - a public news article goes out, and every print is listed in the public "Mint ledger"
    (`/economy` → printing log).
- **Burning** destroys treasury money. Besides manual burns, `burnShare` (10%) of every tax,
  half of the premium season pass price and 10% of every lottery ticket are destroyed
  automatically.
- **Automatic expansion** (`monetary-expansion`, weekly) lets the reference supply grow with
  the active population. Printing up to that reference is inflation-neutral, and growth is
  capped at 2% per week.
- **Crisis stimulus** (`monetary-stimulus`, daily): when the treasury falls below
  `healthCritical`, a stimulus proposal of 5% of supply is created. Staff approve or reject
  it in the panel. With `autoStimulus` turned on, it is applied directly.

Every supply change is stored in `supply_events` together with its before/after metrics.

## Treasury health

`reserve = treasury / supply`. Rewards paid by the treasury are scaled by one factor,
kept between `healthMin` (×0.25) and `healthMax` (×1.2):

- **Treasury health** `√(reserve / healthTarget)`, with `healthTarget` 90% so the genesis
  reserve pays ×1. When the treasury shrinks, rewards fall until taxes and spending refill it.
- **Liquidity gap** `((M_ref × CPI/100) / M)^0.5`, clamped to [0.8, 1.2]: when players hold
  more money than prices have absorbed yet, rewards tighten; when they are short, they open up.

Scarcity is real, and players can see it in `/economy`.

## Prices: the CPI

The CPI starts at 100: **CPI = 100 × S × D**.

- **S = M / M_ref** (`moneyDefinition: 'players'`).
  - **M** is players' money: wallets + banks + locked term deposits, smoothed with a 24 h EMA.
    The treasury is not money in circulation. It pays wages and rewards without changing the
    total supply, so a CPI built on the total never saw players getting richer.
  - **M_ref** = reference real money per player × a 7-day EMA of active players (at least
    10). It can shrink when players leave.
  - The reference per player adapts. It follows real money per player by at most ±10% a day
    (`organicGrowth`): slower growth is progression, faster growth (printing, windfalls) is
    inflation.
  - Below 50k real per player (`perCapitaFloor`) the money term is neutral, so a new server
    neither inflates nor deflates while players save up.
  - `moneyDefinition: 'total'` restores the old supply / reference supply ratio.
- **D** is the demand factor: an EMA of nominal spending divided by real output, clamped to
  [0.85, 1.25].
  - _Spending_ means shop, market and property purchases.
  - _Output_ means shifts, crafted goods and harvested resources. Casino bets and share
    trades are transfers, not production, and are not recorded.
  - Both are recorded in `econ_activity` by `recordActivity()`. The table is append-only, so
    money transactions never wait on a shared row.
- The daily move is capped at ±5%. Printing adds an immediate expectation shock.

Every NPC price (shop, repairs, food, the market base price) is `base × CPI / 100`. Wages
follow the CPI with a 7-day lag, so inflation hurts real wages for a while.

## Interest rate

`monetary-tick` runs every hour and sets a Taylor-style **policy rate** in **% per day**:
neutral 0.20%/day, kept between 0.02% and 0.8%. It rises when 7-day inflation is above
target (0.2%/week) and with the output gap.

- **Real-rate floor:** the rate never falls below `inflation/day + realFloor (0.03) + deposit
  spread`, so bank deposits always beat CPI inflation. Only CPI inflation feeds the floor.
  Deposit interest is paid from the treasury into players' money, so using money growth
  instead would loop.
- `/bank` shows the real return (deposit rate minus inflation).

- Bank deposits earn the policy rate minus a small spread. Interest is paid daily
  (`bank-interest`).
- Term deposits multiply the rate: 3 days ×1.3, 7 days ×1.7, 14 days ×2.2. Breaking a
  deposit early costs a 5% penalty. Active term deposits share the bank capacity.
- Loans cost policy + spread + a risk premium based on the credit score (300–850).
  - When a loan is overdue, 30% of every income is garnished.
  - A default leads to seizure and 7 days of bankruptcy.

## Economy weather (phase)

Boom ☀️ · Expansion 🌤️ · Stable ☁️ · Recession 🌧️ · Crisis ⛈️.

- The phase is derived from real output growth, inflation, treasury health, confidence and
  occasional random shocks.
- It scales wages and business income, moves the stock market and changes how often
  events happen.
- Phase changes are published as news articles.

## Taxes

| Tax                                                  | Default                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------ |
| Transfer (`/pay`, trade coins)                       | 3%, or 8% for accounts younger than 14 days                        |
| Income tax (by net worth, thresholds follow the CPI) | 0% · 5% from 50k · 10% from 500k · 15% from 5M · 25% from 50M      |
| VAT (shop)                                           | 8%, shown on the receipt                                           |
| Capital gains (stocks)                               | 10%                                                                |
| Market fee (city market)                             | 2% (traders pay half)                                              |
| Wealth tax (weekly)                                  | 0.5% above the 99th percentile (at least 10M), at most 5M per week |
| Property tax (weekly)                                | 1% of property value                                               |

Taxes go to the treasury, and `burnShare` (10%) of each one is destroyed.

## Other sinks and faucets

- **Faucets:**
  - daily, weekly and monthly rewards, with streak bonuses of +5% per day up to ×1.5;
  - level-up rewards and quest rewards;
  - salaries from service jobs;
  - NPC purchases on the city market;
  - bank interest;
  - contract pools;
  - giveaways and events, paid from the events budget.
- **Sinks:**
  - taxes and VAT;
  - shop purchases, including food (food refills energy, which feeds the work loop);
  - tool repairs;
  - the premium season pass (150k; half of it is burned);
  - fines;
  - the casino house edge;
  - lottery burns;
  - auction listing fees and commission.
- **Casino:** the bankroll is limited (target 2% of supply; any excess is swept back to the
  treasury). A single payout can't exceed 1% of the bankroll.
  - Every game is provably fair (HMAC-SHA256 seeds; check with `/fair`).
  - Players can set personal loss limits and casino breaks.
- **Gold:** the world holds a fixed 1,000,000 g. 40% sits in the central bank reserve; the
  rest is mined at a decreasing rate. Gold usually rises when confidence falls.

## Checking the balance: the simulator

```bash
pnpm sim --agents 300 --days 30
```

The simulator creates a throw-away `mintora_sim` database next to your main one. Simulated
players then use the real core services: daily rewards, quick shifts, the market, the bank,
the casino, stocks, transfers, the shop and quests. Meanwhile the worker's own scheduled jobs
run on a virtual clock, which drives both JavaScript `Date` and SQL `now()`. The output is:

- a daily table: supply, treasury reserve, CPI, rate, confidence, phase, Gini, median level;
- the median net worth per persona;
- action and error counts;
- a final ledger audit and pass/fail checks (treasury not depleted, CPI in a sane band);
- a JSON report in `sim-report.json`.

Options: `--step <minutes>` (default 15), `--seed <n>`, `--concurrency <n>`,
`--out <file>`. Use it after changing reward or tax defaults.
