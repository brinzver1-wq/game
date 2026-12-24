# 2. Architecture

## Overview

```mermaid
flowchart LR
  subgraph Shop
    page["Product page<br/>widget.js + button"]
    feed["Shop server"]
  end
  subgraph "BODY ID (one Next.js app)"
    api["APIs<br/>shopper, shop, console"]
    worker["3D fit engine<br/>worker threads"]
    ui["Shopper app + shop console"]
  end
  phone["Phone app<br/>(Expo shell)"] --> ui
  page -- "product id, public key" --> api
  feed -- "products, secret key" --> api
  ui --> api
  api --> worker
  api --> db[("Postgres")]
  api --> files[("Encrypted files<br/>disk or S3")]
  api -. "only if configured and agreed" .-> ext["FASHN, Bodygram"]
```

| Folder | What it is |
|---|---|
| `packages/engine` | Body model, garment patterns, cloth simulation, size advice, outfit rules. No framework, no network. Runs in Node and in the browser |
| `packages/viewer` | Three.js stage that shows the body and paints the clothes |
| `apps/web` | Shopper app, shop console, integration guide, all APIs, `widget.js` |
| `apps/stores` | Two fictional shops. They only use the public integration, like any outside shop would |
| `apps/mobile` | Phone app: opens links from shops and shows the shopper app |

## Inside the web app

**Three APIs**, each with its own kind of access. They only check the input and call the services below.

| API | For | Access |
|---|---|---|
| `/api/app` | Shopper app | Login cookie. Only a person's own data |
| `/api/v1` | Shops, see [the integration guide](03-retailer-integration.md) | Secret key from the shop's server. Public key for the button, only on registered websites |
| `/api/console` | Shop console | Login cookie, and being a member of that shop |

**Services**, in `apps/web/src/server`:

| Area | Files |
|---|---|
| Accounts and login | `auth.ts`, `services/confirm.ts`, `services/privacy.ts` (export, deletion, expiry) |
| Body profile | `services/profile.ts`, `providers/body/` |
| Shops, keys and statistics | `services/retailers.ts` |
| Product catalogue | `services/products.ts` |
| Handoff between shop and app | `services/handoff.ts` |
| Try-ons, and the pieces in them | `services/tryon.ts`, `services/pieces.ts` |
| Try-on services | `providers/` |
| First outfit and outfit ideas | `services/styling.ts`, rules in `packages/engine/src/style` |
| Saved looks and wardrobe | `services/library.ts` |

**Login** uses [Better Auth](https://better-auth.com) with email and password. The session is stored in the database for 30 days. The
browser holds a cookie that page scripts cannot read. Someone who only looks around gets a guest account without personal
data; signing up turns it into a real one and keeps the looks. The phone app shows the web app and uses the same cookie.

**Screens** are in `apps/web/src/app`, the parts they are made of in `apps/web/src/components`:

| Screen | Address | Components |
|---|---|---|
| Start page | `/` | `welcome/` |
| Sign up, log in, new password, arriving from a shop | `/signup`, `/login`, `/forgot`, `/start`, `/t/…` | `entry/` |
| Creating a body | `/body/new` | `body/builder`, `body/capture` |
| Home, shops, looks, wardrobe, settings | `/home`, `/discover`, `/looks`, `/wardrobe`, `/settings` | `app/` |
| Your body | `/body` | `body/body-page` |
| Try-on with outfit builder | `/try/…` | `tryon/try-on`, `tryon/outfit`, `tryon/styling`, `tryon/photo` |
| Compare | `/compare` | `tryon/compare` |
| Shop console and guide | `/business` | `business/` |

`stage.tsx` holds the 3D view, `fit.tsx` the size advice and `ui.tsx` buttons, fields and dialogs. All screens share them.

## From the shop to the try-on and back

```mermaid
sequenceDiagram
  participant S as Shop page
  participant B as BODY ID server
  participant A as BODY ID app
  S->>B: public key, product id, colour, size
  B-->>S: link with a random token (15 minutes, works once)
  S->>A: opens the link (app if installed, else browser)
  A->>B: redeems the token
  Note over A,B: No account yet? The product waits up to 24 hours<br/>while the person signs up and builds a body
  B-->>A: try-on with this product on the saved body
  A->>B: "Back to the shop" with chosen size and colour
  B-->>A: product page address with a second one-time token (10 minutes)
  A->>S: opens it
  S->>B: redeems the second token
  B-->>S: size and colour, nothing else
```

Neither address contains personal data. The database stores only hashes of the tokens.

## The first outfit

A new try-on never shows a piece on a half-dressed body. The server adds what is missing around the chosen piece: a top to
trousers, trousers and shoes to a shirt, a shirt under a jacket. No jacket is put over a chosen top, because it would hide it.

- The additions come from the same shop and from the person's own wardrobe, in a size that fits them. A product whose best
  size is far off is never suggested.
- Where the shop has nothing in their size, another connected shop fills in, and the piece says which one. Demo shops never
  appear next to the products of a real shop.
- With a `department`, women's clothes are combined for people who shop women's clothes, and the same for men. A shop that
  has nothing there for them is asked for the department of the chosen piece.
- The chosen piece stays exactly as it was picked and is marked "You picked this". Everything else is marked "Suggested" or
  "From your wardrobe" and can be swapped or removed. **Full outfit** switches the additions off and on.
- If no shop has anything suitable, the avatar wears a neutral base layer, long when the legs would be bare.

The chosen piece appears first, the rest follows a few seconds later.

## How a 3D try-on is calculated

1. **Body.** Height, weight and tape measurements are turned into the shape numbers of a parametric body. Given
   measurements are matched within 1 cm. Everything else is estimated and stays marked as an estimate.
2. **Pattern.** One row of the shop's size chart becomes flat pattern pieces in centimetres. Missing values are filled
   in from typical proportions and listed for the shopper.
3. **Simulation.** The pieces are sewn around the body and settle under gravity, layer by layer. Edges keep the length
   of the pattern, so a small size really is tight. Each layer only depends on the ones below it, so finished layers are
   kept for a while: another jacket size does not calculate the shirt and trousers again, with exactly the same result.
4. **Order of the layers** (`cloth/layers.ts`, `cloth/sight.ts`). From the outside in, every garment is pulled just below
   the one worn over it. Only a hood lies on top. Then the outfit is looked at from 48 directions, and cloth that nobody
   can see is left out of the file.
5. **Result.** A compact 3D file with two extra values per point: how far the fabric is stretched and how far it is from
   the skin. The viewer uses them for the fit map.
6. **Colour, details and hair** are drawn in the browser, so changing the colour needs no new simulation. Long hair falls
   over the clothes, and hair above a hood ends at the hood.

**Comparing** two pieces shows the same body twice in one picture, with one camera. It reuses the stored results, so pieces
that were tried on before appear at once.

The **size advice** does not depend on the picture. It compares size chart and body zone by zone, then varies both within
their uncertainty. "Wins about 6 times out of 10" is the share of those variations in which the same size wins.

Measured on a 4-core cloud machine with one simulation thread, for 27 first outfits from both demo shops on three bodies:

| | Typical | Longest |
|---|---|---|
| The chosen piece alone | 1.9 s | 2.8 s |
| The whole outfit | 4.9 s | 9.2 s |
| Another size of the chosen piece in that outfit | 3.2 s | 4.5 s |

The same look on the same body is stored and not calculated again.

## Try-on providers

Everything specific to a vendor stays inside one file that implements this interface:

```ts
interface TryOnProvider {
  id: string; kind: '3d' | 'photo'; label: string;
  demo: boolean;      // no real model runs, the app says so
  external: boolean;  // personal data leaves our servers, the app asks first
  available(): boolean;
  generateTryOn(input: TryOnInput): Promise<{ jobId: string }>;
  getJobStatus(jobId: string): Promise<ProviderStatus>;
}
```

| Provider | Kind | Active when |
|---|---|---|
| `drape-3d` | 3D | Always. Our own simulation |
| `fashn` | Photo | `FASHN_API_KEY` is set |
| `mock-photo` | Photo | No photo service is set. Watermarked demo |

To add one: create `apps/web/src/server/providers/<name>.ts` and add it to the list in `index.ts`. The first available
provider of a kind is used. Body scans have the same structure in `providers/body/`.

## Data model

| Table | Content |
|---|---|
| `user`, `session`, `account`, `verification` | Login (Better Auth). Sessions store no IP address |
| `consent` | Every permission given or withdrawn, with text version. Rows are never changed |
| `body_profile` | One per person. Input, shape, measurements with source, look, fit preference, version |
| `body_scan` | Photos of a person: encrypted file, expiry date |
| `retailer`, `retailer_member` | Shop, keys (secret only as a hash), allowed websites, who manages it |
| `product` | From a shop, or added by one shopper and visible only to them |
| `handoff` | One press on the button |
| `connected_store` | Shops a person has used |
| `try_on_session`, `try_on_job` | One entry per product someone opened (the “Tried on” list) with its outfit, and each result made for it |
| `outfit_recommendation`, `saved_outfit`, `wardrobe_item` | Suggestions, saved looks, owned pieces |
| `event` | Shop statistics. Has no user id by design |

Migrations are in `apps/web/drizzle` and run when the server starts. Several servers can start at once: a database lock
lets one of them migrate.

## Access rules

- With a mail service connected, a new account can do nothing until its email address is confirmed.
- Every shopper query filters by the signed-in user. Something that belongs to someone else answers 404, not 403.
- A shop's secret key reaches only that shop's products and numbers. The public key works only on registered websites.
- Changes need a request from our own address (CSRF), and pages have a strict content security policy.
- Product pictures are fetched by the server. Internal addresses are blocked at the moment of connecting, and redirects
  are not followed.

These rules are covered by `apps/web/test/access.test.ts`.

## The preview page

`npm run preview` builds a page that shows the product without any server. It is made from the real code: the same screens,
services, database schema, public API and `widget.js`. The database is Postgres compiled for the browser, the 3D engine
runs in a worker on the visitor's device, and the two shops are saved copies of the demo shops. Everything is kept in
the visitor's browser.

Only what needs a server is replaced, by the files in `apps/web/tools/preview`: login (there are no accounts), file
storage, picture processing and the web framework's routing. `build.ts` lists every replacement.

It is for showing and testing. A real shop cannot reach it, and nothing follows a person to another device.

## Decisions

| Decision | Reason |
|---|---|
| Own 3D engine instead of a paid avatar service | No self-serve API offered a persistent 3D body with garments built from size charts. See [feasibility](01-feasibility.md) |
| Garments from size charts, not from 3D scans | Shops have size charts. Almost none have usable 3D files |
| Photo try-on is a second, clearly separated mode | It shows style, not fit |
| One web app plus a thin phone app | One code base to maintain for one person. The phone app adds links, camera and sharing |
| Embedded Postgres for development | `npm run dev` works without installing a database. The same tests also run on a real server |
| One server with Docker for the first version | Cheap, everything in one place, easy to move. See [hosting](07-hosting.md) |
| Rule-based outfit suggestions | Every suggestion has a reason and a real product. A language model can be added later |

## Known limits

- **Shape.** Garments are templates with the product's measurements. Unusual cuts, linings, darts and prints from photos
  are simplified. Shoes are a simple shape without a fit check. Bags, watches, glasses, hats and accessories are shown
  as pictures.
- **Fabric.** Drape settings were tuned by eye, not measured on fabric.
- **Uncertainty.** The typical spread of body measurements is an engineering assumption. It has to be checked with real
  people before the percentages mean much.
- **Scale.** Simulations run inside the web server and the queue is in memory. A restart fails running jobs, and rate
  limits count per server. For more traffic, move the worker to its own service with a database queue. The engine also
  runs in the browser, as the preview page shows, so the calculation could move to the shopper's device.
