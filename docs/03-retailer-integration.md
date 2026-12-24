# 3. Integrating a shop

For the person who builds the shop. The same guide, with your own address filled in, is in the app under
**Shops → Guide** (`/business/docs`). A working example is `apps/stores`: two shops that use nothing but what is
described here.

**You need:** a shop on https and a size chart for each product. No plugin, no cookies, no access to customer data.

## Quick start

**1. Register.** Log in, open `/business`, choose **Register a shop**. You get two keys:

| Key | Where it goes | What it can do |
|---|---|---|
| `pk_…` public key | In the web page | Start a try-on, only from the websites you registered |
| `sk_…` secret key | On your server only | Read and change your products, read your numbers |

The secret key is shown once. You can replace it at any time under **Set up**; the old one stops working at once.

**2. Send a product** from your server:

```bash
curl https://YOUR-BODY-ID-APP/api/v1/products \
  -H "Authorization: Bearer $BODYID_SECRET_KEY" \
  -H "Content-Type: application/json" \
  -d '{
  "products": [{
    "id": "shirt-104",
    "name": "Oxford shirt",
    "brand": "Your brand",
    "category": "shirt",
    "url": "https://www.your-shop.com/products/shirt-104",
    "price": { "amount": 59, "currency": "EUR" },
    "images": ["https://www.your-shop.com/img/shirt-104.jpg"],
    "fit": "regular",
    "fabric": "poplin",
    "colours": [{ "name": "White", "hex": "#f4f4f1" }, { "name": "Navy", "hex": "#1f2a44" }],
    "sizes": [
      { "label": "S", "garment": { "chest": 51, "length": 73, "shoulder": 44, "sleeve": 63 } },
      { "label": "M", "garment": { "chest": 54, "length": 75, "shoulder": 45.5, "sleeve": 64.5 } }
    ],
    "styles": ["smart-casual", "classic"],
    "seasons": ["spring", "autumn"]
  }]
}'
```

Answer: `{ "created": 1, "updated": 0 }`. You can also paste the same JSON in the console under **Products**.

**3. Add the script and the button** to the product page:

```html
<script src="https://YOUR-BODY-ID-APP/widget.js" data-key="pk_your_key" async></script>

<button data-body-id-tryon
  data-product-id="shirt-104"
  data-colour="Navy"
  data-size="M"></button>
```

**4. Use the shopper's choice** when they come back (optional):

```js
document.addEventListener('bodyid:return', (event) => {
  const { productId, size, colour } = event.detail; // size and colour can be null
  selectSize(size);
  selectColour(colour);
});
```

## Products

| Field | Needed | Meaning |
|---|---|---|
| `id` | Yes | Your product number. Letters, numbers and `. : _ -`. Sending it again updates the product |
| `name`, `brand` | Yes | As shown in your shop |
| `category` | Yes | See below |
| `url` | Yes | Product page, https |
| `colours` | Yes | 1 to 40. `name`, `hex`, optional `image`. The first one is the default |
| `sizes` | Yes | 1 to 40. `label` plus `garment` and/or `body`, see [size charts](#size-charts) |
| `description` | | Up to 4,000 characters of plain text |
| `images` | | Up to 12 https addresses. The app shows them from your server |
| `price` | | `amount` and `currency` (three letters) |
| `fit` | | `slim`, `regular`, `relaxed`, `oversized` |
| `department` | | `women`, `men` or `unisex`. Decides which of your products are combined for whom |
| `fabric` | | `jersey`, `heavyJersey`, `rib`, `fleece`, `knit`, `poplin`, `denim`, `twill`, `wool`, `nylon`, `puffer`, `leather`, `satin` |
| `stretchPct` | | How far the fabric stretches in width, 0 to 40 |
| `construction` | | For example `{ "neck": "v", "open": true, "elastic": true, "tuckable": true }` |
| `look` | | Pattern, second colour, print text, pockets and similar details |
| `styles` | | For outfit suggestions: `casual`, `streetwear`, `minimalist`, `smart-casual`, `sport`, `elegant`, `oversized`, `modern`, `classic` |
| `seasons` | | `spring`, `summer`, `autumn`, `winter`. Empty means all year |
| `formality` | | 1 (sport) to 5 (formal), 2 if not sent |
| `model3d` | | Address of your own 3D file. Stored, not used yet |
| `active` | | `false` takes the product offline |

| Shown as | Categories |
|---|---|
| Draped in 3D with a fit check | `t-shirt`, `shirt`, `sweater`, `hoodie`, `jacket`, `coat`, `trousers`, `jeans`, `shorts`, `skirt`, `dress` |
| Simple 3D shape, no fit check | `shoes` |
| Picture next to the avatar | `bag`, `watch`, `glasses`, `hat`, `accessory` |

### What shoppers see next to your product

A try-on opens as a complete outfit. The other pieces come from **your own catalogue** and from the shopper's wardrobe, in a
size that fits them. If you have nothing in their size for a part of the body, another connected shop fills that gap, marked
with its name. Beyond that, other shops only appear when the shopper switches them on. Better data gives better outfits:
send `department`, `styles`, `formality` and `seasons`, and at least one top, one pair of trousers or a skirt, and shoes.

## Size charts

This decides the quality of the result. Measure the garment lying flat, in centimetres. **Widths are half of the way
round.**

| Key | Where to measure |
|---|---|
| `chest` | Armpit to armpit |
| `length` | Highest shoulder point to hem |
| `shoulder` | Shoulder seam to shoulder seam across the back |
| `sleeve` | Shoulder seam to end of sleeve |
| `waist` | Across the waistband |
| `hip` | Widest point below the waistband |
| `rise` | Crotch seam to top of waistband, front |
| `inseam` | Crotch seam to end of leg |
| `thigh`, `knee` | One leg, just below the crotch and at knee height |
| `hem` | Across the bottom edge, or one leg opening |
| `bicep`, `cuff` | Sleeve just below the armpit, and at its opening |

Send at least `chest` and `length` for tops, `waist` and `hip` for trousers and skirts. BODY ID fills in the rest from
typical proportions and tells the shopper that it did.

If you only publish body sizes, send ranges: `{ "label": "M", "body": { "chest": [92, 98], "waist": [78, 84] } }`.
BODY ID then estimates the cut and says so.

## The button

- An empty button gets the standard look. A button with content keeps your design. `data-label` changes the text.
- Colour and size are read when the shopper presses the button, so keep the attributes up to date.
- Buttons that are added to the page later are found automatically.
- From your own code: `BodyID.open({ productId: 'shirt-104', colour: 'Navy', size: 'M' })`.
- If something fails, the button shows a short message and the page receives a `bodyid:error` event with a code.
- To try the button on your own computer, add an address like `http://localhost:3000` under **Set up**. Product pictures
  still have to be reachable over https.
- With a content security policy, allow the BODY ID address in `script-src` and `connect-src`, and give the script tag
  your `nonce`.

## API

Send the secret key as `Authorization: Bearer sk_…`. Answers are JSON.

| Call | What it does |
|---|---|
| `GET /api/v1/store` | Your shop, allowed websites, public key |
| `GET /api/v1/products` | Your products, newest change first, at most 1,000 |
| `POST /api/v1/products` | Create or update up to 100 products. All or none are saved |
| `GET`, `PUT`, `DELETE /api/v1/products/{id}` | One product. `DELETE` takes it offline |
| `GET /api/v1/tryons` | The latest 200 visits |
| `GET /api/v1/analytics?days=30` | Totals, per day and per product, up to 365 days |

A visit contains the product and how far it went, never who it was:

```json
{ "id": "hof_…", "product": { "id": "shirt-104", "name": "Oxford shirt" }, "colour": "Navy", "requestedSize": "M",
  "status": "returned", "createdAt": "2026-12-24T10:47:24.513Z" }
```

`status` is one of `created`, `opened`, `completed`, `returned`, `expired`.

**Errors** always look like this. For invalid input, every wrong field is listed:

```json
{ "error": { "code": "invalid_input", "message": "products.0.url: must be a full https:// address",
  "issues": [{ "path": "products.0.url", "message": "must be a full https:// address" }] } }
```

| Code | Reason |
|---|---|
| 401 `invalid_key` | The key is missing, wrong or was replaced |
| 403 `origin_not_allowed` | The page with the button is not on a registered website |
| 400 `return_url_not_allowed` | The page address does not belong to the shop |
| 404 `not_found` | The product was never sent, or was taken offline |
| 400 `invalid_input` | See `issues` |
| 429 `too_many_requests` | More than 300 calls per minute with one key |

## What a shop receives

Products, counts, and the size and colour a shopper chose before going back. **Never** bodies, measurements, photos,
names or email addresses. BODY ID does not say whether two visits were the same person, and does not know what was bought.

## Before you go live

- [ ] Each product shows **Garment measured** in the console
- [ ] The button opens the right product, colour and size
- [ ] "Back to the shop" selects the chosen size on your page
- [ ] The visit appears in the console
- [ ] Your privacy notice mentions the button (ask your data protection adviser for the wording)

## Not available yet

Plugins for Shopify, WooCommerce and similar systems, automatic reading of product feeds, use of your own 3D files,
sales and returns reporting, and several people managing one shop.

## For the operator of BODY ID: listing a shop

Anyone with an account can register a shop. Its products are only shown to its members and to people who came through its
button. To show a shop to everyone under **Shops**, check it and then run this on the database:

```sql
update retailer set listed = true where slug = 'the-slug';
```
