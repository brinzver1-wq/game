# 1. Technical feasibility and provider research

Research date: 23 December 2026.

**How this was checked.** The build environment could not open the vendors' documentation sites directly. FASHN was
verified against the type definitions in its official TypeScript SDK (`fashn@0.15.0` on npm). Everything else comes from
search extracts of the vendors' own documentation. Where only marketing or third-party pages were found, the table says
so. Re-check pricing and terms before you sign anything.

## The finding that shaped this build

Photo try-on is becoming a free feature of the big shopping platforms:

- **ChatGPT** launched virtual try-on globally on 1 October 2026. It works on product listings from many stores and
  keeps the shopper's reference photo for next time. OpenAI states that the images
  [do not guarantee fit or size](https://www.techrepublic.com/article/news-chatgpt-virtual-try-on-shopping-favorites/).
- **Google Shopping** has offered try-on with your own photo since 2025, and
  [from just a selfie since December 2025](https://techcrunch.com/2025/12/11/googles-ai-try-on-feature-for-clothes-now-works-with-just-a-selfie/) (US first).
- **ASOS** launched its own try-on with Aiuta in
  [February 2026](https://www.asosplc.com/news-and-media/latest-news/asos-launches-hybrid-approach-to-virtual-try-on-giving-customers-a-unique-way-to-shop-with-confidence/).
  **Zara** builds an avatar from two photos.

"One saved picture of you, usable in many stores" is therefore no longer unique. What none of them promise is **fit**.
Size and fit is the most cited reason for clothing returns: 53% of surveyed US brands and retailers in 2023, and nearly
70% of returning shoppers in a 2026 estimate ([Coresight](https://coresight.com/research/the-true-cost-of-apparel-returns/)).

So this MVP puts its effort into a persistent *measured* body and garments built from real size-chart numbers. AI photo
try-on is a pluggable second mode.

## Provider comparison

| Provider | Body creation | Persistent body ID | Output | API access | Price found | Verdict |
|---|---|---|---|---|---|---|
| **FASHN** | None, uses a photo | No, you resend the photo | 2D image | Self-serve key, official SDKs | [$0.075 per credit](https://fashn.ai/products/api). v1.6 = 1 credit, Max = 1–5 | **First photo provider** |
| **WEARFITS** | Face image + body photo, silhouette, size or measurements | Yes, `digitalTwinId`, [cached 30 days by default](https://api.wearfits.com/digital-twin-api) | 2D image for clothing, AR/3D for shoes | API key, OpenAPI spec | No per-try-on price found | Strong second photo provider |
| **Google Vertex VTO** | None | No | 2D image | Google Cloud project | [about $0.06 per image](https://futureagi.com/llm-cost-calculator/vertex-ai/virtual-try-on-001) (third party) | Good backup. One tracker lists deprecation in March 2027, so check first |
| **Perfect Corp (YouCam)** | None | No | 2D image | Self-serve, free trial units | [about $0.10 per result](https://yce.perfectcorp.com/ai-api/blog/ai-clothes/virtual-try-on-api-pricing) | Good backup |
| **Bodygram** | 2 photos + height, weight, age, gender | Measurements and an `.obj` body | 3D mesh, no texture | Platform API key + org ID | No public per-scan price | **First body-scan provider** |
| **3DLOOK FitXpress** | 2 photos | By measurement ID | Measurements + 3D model | Token through sales, no self-serve trial | [about $1,000 per month for 500 scans](https://insider.fitt.co/press-release/3dlook-the-leader-in-ai-powered-mobile-body-scanning-launches-fitxpress-the-first-comprehensive-fitness-monitoring-and-predictive-body-modeling-solution/) (press listing) | Later, if accuracy tests beat Bodygram |
| **Reactive Reality / PICTOFiT** | 3D avatar from a phone | Inside their SDK | 3D and 2D | Only a Shopify app manual is public | Contact sales | Enterprise partner, not an MVP dependency |
| **Style.me** | Measurements and body shape | Inside their plugin | 3D | No public developer docs found | Contact sales | Competitor more than supplier |
| **SAM 3D Body** (Meta, self-hosted) | One photo | You own the output | 3D parametric body (MHR) | Open weights, [custom SAM licence](https://github.com/facebookresearch/sam-3d-body/blob/main/LICENSE) | GPU time only | Best long-term route to owning the scan step |

No provider was found that documents a **360° video** scan through a public self-serve API. The documented industry norm
is two photos plus height. The app therefore guides the user through a front and a side capture.

## What is real in this MVP and what is not

| Capability | Status |
|---|---|
| 3D body solved from the user's measurements | Real. Runs without any external service |
| 3D garments built from size-chart numbers and draped with cloth physics | Real simulation. The garment is a template with the product's measurements, not a scan |
| Size recommendation | Real calculation, always shown as an estimate |
| AI photo try-on | Real FASHN adapter. Needs `FASHN_API_KEY` and has not been run against the live API |
| Photo body scan | Real Bodygram adapter. Needs credentials and has not been run against the live API |
| Mock photo provider | Demo only. Every output is watermarked |

## Building blocks and licences

- **Body mesh and shape targets:** MakeHuman data as bundled by [Anny](https://github.com/naver/anny) (NAVER), CC0 1.0.
  Commercial use is allowed. SMPL and SMPL-X were rejected because their free licences are non-commercial.
- **Not used:** the older MakeHuman package in Ubuntu, because that copy is marked AGPL-3.

## Rules that affect the product

- **EU AI Act, Article 50.** Transparency duties for AI-generated content have
  [applied since 2 August 2026](https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force).
  The app labels every AI image as AI-generated. Get this reviewed by a lawyer before launch.
- **GDPR.** Body photos and measurements are personal data. See [privacy and security](05-privacy-security.md).
