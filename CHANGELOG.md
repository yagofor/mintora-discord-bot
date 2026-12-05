# Changelog

Every release is a `## <version> - <date>` section. When the version in
`package.json` changes, the bot posts that section to the support server's
#changelog channel automatically (translations: `CHANGELOG.<locale>.md`).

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
