# Name and logo

The source code of Mintora is free software under the
[GNU AGPL v3.0](LICENSE). The license covers the code. It does **not** give you the right
to use the Mintora name and logo for your own bot.

## What is reserved

- The name **"Mintora"** as the name of a Discord bot, website or service.
- The brand images, © YaGo, all rights reserved:
  - `packages/discord-ui/assets/brand/` (coin logo, bot avatar and banner);
  - `apps/web/app/icon.png`, `apps/web/app/apple-icon.png`,
    `apps/web/app/opengraph-image.png`, `apps/web/app/twitter-image.png`;
  - `apps/web/public/brand/logo.png`.

The code that draws these images and the custom emoji set in
`packages/discord-ui/assets/emojis/` (including the in-game currency emoji) are covered by
the AGPL like the rest of the code. The Fluent Emoji artwork keeps its own MIT license (see
`packages/discord-ui/assets/EMOJI-NOTICE.md`).

## What you can do

- Use, change and run the code under the terms of the AGPL.
- Say that your bot is "based on Mintora" or "a fork of Mintora".
- Use the name to talk about this project, for example in a blog post or a review.

## What you cannot do

- Run a public bot or website called "Mintora", or one that uses the reserved images.
- Make your instance look like the official bot, or suggest that it is endorsed by the
  Mintora project.

## Giving your instance its own identity

1. In `.env`, set `BOT_NAME`, and if you like `CURRENCY_NAME`, `CURRENCY_SYMBOL` and
   `BRAND_COLOR`.
2. Replace the reserved images listed above with your own.
3. Set your own avatar and banner in the Discord Developer Portal.
4. Point the legal pages at yourself: see [docs/DEPLOY.md](docs/DEPLOY.md#legal-pages).

If you are not sure whether your use is fine, open an issue and ask.
