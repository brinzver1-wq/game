# BODY ID

**Your body. Your wardrobe. Every store.**

One digital body per person, used to try on clothes from independent shops. A shopper presses **Try it on with BODY ID**
on a product page and sees that product on their own body, in the right size, with a fit check and outfit ideas.

![A jacket from a demo shop on the avatar, with size advice](docs/img/try-on.webp)

| Two shops, one body | Where it is tight or loose | Two independent demo shops |
|---|---|---|
| ![Jackets from two shops next to each other](docs/img/compare.webp) | ![Fit map](docs/img/fit-map.webp) | ![Demo shops](docs/img/shops.webp) |

## Start it

You need Node 22.18 or newer. No database, no account, no API key.

```bash
npm install
npm run setup     # creates .env with random secrets
npm run dev
```

| Address | What |
|---|---|
| http://localhost:3000 | BODY ID |
| http://localhost:4001 | Norrvik, demo shop that publishes garment measurements |
| http://localhost:4002 | Kiosk 66, demo shop that publishes body sizes only |
| http://localhost:3000/business | Shop console, with a guide for integrating a shop |

**Try the main journey:** open Norrvik, pick a product, press **Try it on with BODY ID**, create an account and a body.
Your product is waiting. Change the size, take an outfit idea, save the look, go back to the shop. Then do the same at
Kiosk 66: your body is already there, and **Compare** puts both pieces next to each other.

On your phone: `npm run dev:phone` prints an address for the same Wi-Fi. For the phone app, see
[docs/04](docs/04-mobile-app.md).

To show it to someone: `npm run preview` writes a page to `.data/preview` that runs the whole product inside the browser,
both shops included. Put that folder on any static web host. It has no accounts, so it is not for customers.

## What is real and what is a demo

| Part | State |
|---|---|
| Avatar from height, weight and tape measurements | Real |
| 3D try-on from the shop's size chart, size advice, fit map | Real calculation, always shown as an estimate. **Not yet checked with real people** |
| Two pieces, shops or sizes side by side on the same body | Real |
| Complete outfit around every piece, more outfit ideas | Real products from connected shops, chosen by rules |
| Shop integration, console, one-time links | Real. The two shops are fictional |
| Photo try-on | **Demo** with a watermark, until you connect FASHN |
| Body scan from two photos | **Demo** walk-through, until you connect Bodygram |
| Phone app | Builds for iOS and Android. **Not yet run on a phone** |

The adapters for FASHN and Bodygram were tested against stand-ins, not the live services.

Not built: 360° video scan (no provider offers it through an open API), notifications, other languages, payments, Shopify
and WooCommerce plugins.

## Connect real services

Put the keys into `.env` on the server and restart. Nothing else changes.

| Variable | Replaces |
|---|---|
| `FASHN_API_KEY` | Watermarked demo picture → AI photo try-on, [about $0.075 per picture](https://fashn.ai/products/api) |
| `BODYGRAM_API_KEY`, `BODYGRAM_ORG_ID` | Demo capture → measurements from two photos |
| `RESEND_API_KEY`, `MAIL_FROM` | Emails shown at `/dev/mail` → real emails. New accounts then confirm their address with a code |
| `DATABASE_URL` | Embedded database → your Postgres |
| `S3_…` | Encrypted files on disk → encrypted files in S3-compatible storage |

`.env.example` explains every setting.

## Put it online

One small EU server with Docker is enough: app, database, https and backups for about €6 to €10 a month. The
[hosting guide](docs/07-hosting.md) has every step. In short: point a domain to the server, create `.env`, and run

```bash
docker compose up -d --build
```

Work through the open points in [privacy and security](docs/05-privacy-security.md) **before** real customers use it.

## Tests

```bash
npm run typecheck
npm test                          # engine, backend and phone link rules
npx playwright install chromium   # once
npm run test:e2e                  # five journeys in a real browser, starts the app if it is not running
```

To run the backend tests on a real Postgres server, set `TEST_DATABASE_URL`. Tested with Node 22 and 24.

## Where things are

```
packages/engine    body model, garments, cloth simulation, size advice, outfit rules
packages/viewer    3D stage
apps/web           shopper app, shop console, APIs, widget.js
apps/stores        two demo shops that only use the public integration
apps/mobile        phone app (Expo), installed separately
deploy             https settings and backup script for your server
docs               see below
```

1. [Feasibility and providers](docs/01-feasibility.md)
2. [Architecture](docs/02-architecture.md)
3. [Integrating a shop](docs/03-retailer-integration.md)
4. [Phone app](docs/04-mobile-app.md)
5. [Privacy and security](docs/05-privacy-security.md)
6. [Honest business validation](docs/06-business-validation.md): read this one before you invest more time
7. [Hosting](docs/07-hosting.md)

## Licences

The body model uses MakeHuman data (CC0) as bundled by [Anny](https://github.com/naver/anny). The fonts are under the SIL
Open Font Licence, libraries keep their own licences. BODY ID itself has no licence yet: choose one before you publish or
share the code.
