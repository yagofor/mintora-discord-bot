# Changelog

Every release is a `## <version> - <date>` section. When the version in
`package.json` changes, the bot posts that section to the support server's
#changelog channel automatically (translations: `CHANGELOG.<locale>.md`).

## 1.2.1 - 2026-12-17

### ⚖️ Balance

- **Business income:** idle business revenue now follows how many people are playing Mintora: it is lower while few players are active and returns to full as more people play.
- Bank deposit interest no longer rises with inflation; loans still get more expensive when prices climb.
- Rewards can shrink to half (was 80 %) while players hold far more money than prices have absorbed.
- Money of players who have not played for a week no longer pushes prices up for everyone else.

## 1.2.0 - 2026-12-14

### ✨ New

- **`/vote`:** vote for Mintora on top.gg every 12 hours for coins, energy and XP. Votes build a streak (+10 % per vote, up to +100 %) with crates on every 3rd and 7th vote; top.gg's weekend multiplier doubles the reward. Opt-in **vote reminders** DM you when the next vote opens (`/vote` or `/settings`).
- **Nothing arrives unexplained:** season prizes, lottery wins, contract payouts and other money you receive while away are announced by DM; if your DMs are closed, they are shown privately after your next command.
- `/energy` has a refresh button.
- **Server announcements:** server admins can pick a channel with `/server` to receive Mintora updates and season results, in the server's language.

### 🔧 Improved

- Work mini-games can reach 100 % again: time targets now include Discord's click round trip (harvest, fishing, rhythm and the rest).
- Opening a crate from the inventory shows the loot on the item card itself.
- Casino `all` bets your largest allowed bet (VIP limit and daily loss limit), not the whole wallet.
- The shop only offers quantities you are allowed to buy.

### ⚖️ Balance

- Global bonuses of the same kind no longer stack; a repeated contract bonus extends the running one.
- A contract's server-wide bonus needs at least 3 contributors.
- Season prizes need at least 5,000 season XP and scale with the number of qualified players.
- Cooking recipes give less XP (food already returns more energy than it costs).
- Fixed a bug that quietly pushed inflation up.

### 🐛 Fixed

- The bot no longer goes down when the connection to Discord drops for a moment, and the live status / leaderboard panels are no longer posted again after a network error.
- Server leaderboards no longer show empty last pages.

## 1.1.0 - 2026-11-10

### ✨ New

- **Ask the bot:** mention @Mintora with any question — commands, items, prices, jobs, businesses, stocks or the economy — and get an answer from live game data, in your language.
- **New market board:** price tiles with 24h trends, sparklines, your own stock and a 🎒 _My items_ tab. Sell everything in one tap.
- **Amount suggestions everywhere:** money and quantity fields suggest _All / Half / 25 %_ with the exact value, and accept `all`, `half`, `25%`, `2.5k` in every language.
- **Playing cards:** blackjack and higher-or-lower now use real card artwork.
- **Read in your language:** live events, giveaways and changelog posts got the translate menu, like economy news.
- **Live status:** the bot's status rotates through the economy weather, the hottest stock, the jackpot, the lottery pot and the latest headline.

### 🔧 Improved

- `/market sell` only lists items you own, with how many you can sell.
- `/stocks sell` accepts `all` / `half` / `25%` of your shares.
- New Mintora emoji set, coin logo and profile art.

### 🐛 Fixed

- Emojis inside cards (blackjack, higher-or-lower) showed as broken text.
- Typing `all` / `hepsi` in sell quantity fields was rejected.
