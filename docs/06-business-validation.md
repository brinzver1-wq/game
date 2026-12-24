# 6. Honest business validation

Research date: 24 December 2026. "Self-reported" marks numbers that come from the company that sells the product.

## Short answer

The software works, but the business is unproven. The original idea, one picture of you that tries on clothes from any
store, is **no longer special**: ChatGPT and Google do it for free. What is still open is **telling people honestly which
size fits, in every shop, from one body they control**. That is harder to copy, and also harder to sell. A very similar
company tried it in 2011 and ended up selling size advice to retailers instead.

Do not spend months on features now. Spend a few weeks finding out whether the size advice is right, and whether one real
shop wants it.

## What is genuinely new here?

| Part | New? |
|---|---|
| Trying clothes on a photo | No. [ChatGPT](https://techcrunch.com/2026/10/01/chatgpt-can-now-virtually-try-on-clothes-for-you/) launched it for many stores in October 2026. Google and [Zara](https://www.cityam.com/?p=2389467) have it too |
| A profile that works in many shops | No. [True Fit](https://www.truefit.com/fit-intelligence-spec) does this with purchase data and claims over 400 million shoppers (self-reported) |
| A 3D avatar with measurements | No. Several companies sell it to retailers |
| The garment built from the shop's size chart, draped on your measured body, with a fit map and an honest probability | Unusual. We found no consumer product that combines this |
| The shopper owns the profile, and shops never see it | Unusual. True Fit and similar services belong to the retailer side |

The technology is an advantage of months, not years. A larger company could build it.

## Who else is there?

- **Free and huge:** ChatGPT, Google. They show style, and say openly that they do not guarantee fit. Google's version is
  [not yet available in most of continental Europe](https://pasqualepillitteri.it/en/news/2464/google-virtual-try-on-gemini-guide)
  (secondary source).
- **Size advice for retailers:** True Fit, Fit Analytics, [Bold Metrics](https://boldmetrics.com/platform), 3DLOOK. They
  have years of purchase and return data, which you do not.
- **Browser extensions that work on any shop:** [Clad](https://chromewebstore.google.com/detail/clad/coefnnjjnmkjbefdnchahkfcejdjdpgf),
  [Mirrorly](https://www.producthunt.com/products/mirrorly) and others. Most have few users.
- **Retailers with their own try-on:** ASOS, Zara, and [the group behind Diesel and Marni](https://www.cxnetwork.com/omnichannel/news/diesel-and-marni-parent-group-rolls-out-virtual-try-on-experience).

### It has been tried before

- **UPcload** (Berlin, 2011) let people measure themselves with a webcam and
  [share that profile with partner shops](https://www.foerderland.de/digitale-wirtschaft/netzwertig/news/artikel/revolution-des-e-commerce-upcload-startet-offiziell/).
  It became [Fit Analytics](https://techcrunch.com/2021/03/17/snap-is-taking-a-significant-step-into-fashion-e-commerce-with-its-acquisition-of-fit-analytics/),
  which sells a size finder to retailers.
- **Metail** offered shops an avatar called MeModel in the mid-2010s. A later overview
  [found no current information about it](https://www.sciencedirect.com/topics/engineering/my-virtual-model). The company
  moved on to [tools for fashion brands](https://metail.com/).

We did not find out why they changed course. A likely reason is that the retailer pays, so the retailer's wishes win. Ask
former employees before you repeat it.

## Is the user-controlled profile a real advantage?

Partly. It matters to people who care about privacy, and in Europe it is a good argument towards retailers. But few people
choose a shopping tool because of privacy alone. It only becomes an advantage when the profile already works in the shop
where someone is. With two shops, it does not.

## Why would a retailer add the button?

**For:** returns are expensive. US online clothing returns were
[about 24% in 2023](https://coresight.com/research/the-true-cost-of-apparel-returns/), and size and fit is the most
cited reason. The button costs a shop little work and brings no body data it would have to protect.

**Against, and expect to hear this:**

- "Prove it lowers returns." You cannot yet. Vendors claim large effects, for example 32% fewer returns at Bold Metrics
  (self-reported). We found no independent proof, and one independent study found that relying on size finders
  [did not improve fit](https://www.elsevier.es/en-revista-journal-innovation-knowledge-376-articulo-fits-like-glove-knowledge-use-S2444569X25001246).
- "You send my customer away from my product page." This is a real weakness of the button, and the first thing to measure.
- "We don't have garment measurements." Many shops only publish body sizes. The result is then clearly weaker.

The best first customers are small brands with their own shop, exact garment measurements, high return costs and no
in-house technology. Not marketplaces.

## Why would shoppers come back?

| Reason | Strength |
|---|---|
| "It told me M and M fitted" | Strong, but only if the advice is right |
| Body is already there in the next shop | Strong, but needs many shops |
| Saved looks, wardrobe, outfit ideas | Weak alone. Many apps offer this |
| Fun of the avatar | Wears off quickly |

People buy clothes a few times a month at most. An app they rarely need is forgotten, so links from shops matter more
than the app icon. The form for adding any product by hand works without shop partners, but it is too slow for daily use.

## Biggest technical obstacles

1. **Is the size advice right?** Untested with real people. Everything depends on this.
2. **Garment measurements.** Size charts are incomplete, inconsistent, and sometimes wrong.
3. **Measuring a body at home.** A tape measure is tedious and people make mistakes. A photo scan costs money per person
   and has its own error.
4. **Looks.** The 3D result shows proportions and fit. It does not look like a photograph, and people compare it with
   ChatGPT.
5. **Fabric.** Stretch and drape are estimated from the fabric type.

## Cost per try-on session

Example: one person opens a product in its first outfit, compares three sizes and tries another outfit.

| Item | Basis | Cost |
|---|---|---|
| 3D simulation | About 20 seconds of one processor core (measured), at [about $0.04 per core and hour](https://aws.amazon.com/fargate/pricing/) | $0.0002 |
| Storage and data transfer | 0.2 to 0.8 MB per result, plus 0.9 MB once per device for the body model (measured) | under $0.001 |
| **Session in 3D** | | **under $0.002 in usage** |
| One AI photo with FASHN | [$0.075 per picture](https://fashn.ai/products/api) | $0.08 |
| **Session with two AI photos** | | **about $0.15** |
| Photo body scan, once per person | 3DLOOK is listed at [about $1,000 per month for 500 scans](https://insider.fitt.co/press-release/3dlook-the-leader-in-ai-powered-mobile-body-scanning-launches-fitxpress-the-first-comprehensive-fitness-monitoring-and-predictive-body-modeling-solution/). Bodygram publishes no price | about $2 |

A small server costs the same whether it is used or not. At $20 a month and 1,000 sessions, that is $0.02 per session. One
simulation thread handles about 180 such sessions per hour.

So 3D can be free for shoppers, AI photos need a limit or a paying shop, and scans need a clear reason. Fixed costs come
on top: hosting, database, email, app store accounts, and legal advice, which will be the largest at the start.

## Before a real pilot

1. **Test the size advice.** 20 to 30 people of different builds, 5 garments each, measured by you. Compare the advice
   with the size they choose in front of a mirror. Decide the target before you start, for example 70% exact match and 95%
   within one size. This is a suggestion, not an industry standard.
2. **Compare it with the shop's own size table.** If BODY ID is not clearly better, stop or change direction.
3. **Talk to 10 small brands.** Ask for their return rate and size charts, not for their opinion.
4. **Settle the legal points** in [privacy and security](05-privacy-security.md), at least the impact assessment, the
   privacy notice and the contracts.
5. **Try the phone app on real phones**, and put the server on https with a proper database.
6. **Run one pilot** with one brand, where half of the visitors see the button. Measure purchases and returns, not
   clicks. Agree on the return data first. Without it the pilot proves nothing.

## Signs to stop or change direction

Our suggestions, not industry standards:

- The advice is no better than the shop's size table
- Fewer than about 1 in 20 people who see the button press it
- Brands like it but will not share return data or pay for a pilot
- People use the avatar once and then only ask for photo-like pictures

If the advice is good but shoppers do not come back, consider what the others did: sell size advice to brands, with the
engine you already have.
