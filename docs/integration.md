# DIGITAL DROP — Telegram and catalog integration (v0.5)

## Telegram setup
1. Open @BotFather and use /newbot (or choose an existing bot).
2. Choose a display name DIGITAL DROP and a unique bot username.
3. Use /mybots → select bot → Bot Settings → Configure Mini App → Enable Mini App. Set the HTTPS URL: https://digital-drop.nazar-bronnikov22.workers.dev/
4. Optionally configure the menu button with /setmenubutton and the same URL.
5. Test the main app using https://t.me/<botusername>?startapp.

The prototype uses Telegram WebApp ready/expand and BackButton. No bot token is required in the website or repository. Do not send tokens in chat or commit them. No authentication or personal data processing is implemented; initData is used solely to detect launch context, not to authorize users. Payments remain disabled; digital goods sold within Telegram must use Telegram Stars.

## Catalog
The browser reads public/catalog.json, version 1, mode demo. The current schema is demo-only: each product has a unique id, name, detail, platform, cat (games/cards/subs), region (US/EU/Global), price (nonnegative), currency EUR, color (six-digit hex), art (0–7), and demo:true. The client validates these fields and escapes product strings. It fails closed if the catalog is invalid or unavailable.

## Planned live integration (not enabled)
- Confirm written permission, official feed/API documentation, eligible partner status and compliant payout/tax terms with Playerok, Plati.Market and GGSel.
- Implement provider adapters server-side in Workers, keep API secrets in Cloudflare secret bindings, normalize product IDs, seller, regional activation, currency, price, stock, update time and authorized affiliate URL.
- Validate links against approved seller domains and validate data before publishing. Retain the last valid snapshot, mark stale offers and disable unavailable products. Schedule refresh only within provider rate limits.
- Add a separate live schema/UI mode and verify affiliate disclosure and purchase rules; don't repurpose demo prices. No in-app payments or alternate payment routing without Telegram compliance.
- Start with one approved provider; add others after testing. No scraping or payment collection is configured.

Current release does not fetch any seller API, has no scheduled synchronization, no payment processing and no Telegram bot backend.
