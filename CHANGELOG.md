# Changelog

Every release is a `## <version> - <date>` section. When the version in
`package.json` changes, the bot posts that section to the support server's
#changelog channel automatically (translations: `CHANGELOG.<locale>.md`).

## 1.3.0 - 2026-12-21

### ✨ New

- **Notification settings:** `/settings` has a new **Notifications** tab. Choose which DMs you get: transfers, banking, robberies, markets, rewards, and the daily, energy and vote reminders, each on its own. Quick buttons turn everything on, only the important ones, or everything off. Ban and appeal messages always arrive.
- **New `/stocks` board:** the stock market now looks and works like `/market`: a picture board with price, 24 h change and a mini chart for every company; tabs for all stocks, industry, services and your own shares; pages; and a top gainer / top loser summary. Buying, selling, orders, IPOs and charts work as before.

### ⚖️ Balance

Mintora's economy paid far more for luck and idle income than for actually playing. This update makes working, contracts, crafting and the market the main way to earn.

- **Work pays more:** service job wages are up 60 %, and miners, farmers, lumberjacks and fishers gather about 50 % more per shift. Shop food costs 50 % more, so energy keeps the same value.
- **Businesses:** revenue is about 70 % lower and running costs rise to 25 %. A business now pays for itself in roughly 3–4 weeks instead of a few days. You can own each business only once, and the auto manager costs 300,000 and only collects for players who played in the last 48 hours.
- **Crates:** coin pouches in crates are much smaller (legendary 60k–200k, epic 15k–45k, seasonal 20k–60k, rare 3k–9k, common 500–1,500); item drops are unchanged. Epic and legendary crates are cheaper in the shop (200k and 1M). Crates no longer appear in daily deals, and the black market no longer sells legendary crates below the shop price.
- **Season:** season prizes are now 250k / 125k / 50k / 20k. The free track gives common, rare and epic crates; the premium pass costs 250,000 and gives fewer high-tier crates, still ending with a legendary crate.
- **Votes:** a vote pays 1,000 coins; vote crates come on every 5th (common) and 14th (rare) vote.
- Weekly reward 5,000, monthly reward 15,000. Achievement coin rewards are lower at the higher tiers.
- The starting casino bet limit is 10,000.

### 🐛 Fixed

- The same stock market news (trading halts) was posted again every ten minutes. A halted stock is no longer halted again for the same move, and news is never posted twice.
- Sector news is calmer: fewer headlines, no opposite news about the same sector within a few hours, and smaller price jumps.
- Giveaway wins are now delivered by DM.
- Overdue loan warnings are kept in your inbox when your DMs are closed.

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
