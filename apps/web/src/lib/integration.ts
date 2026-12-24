/** The code samples shown in the console and in the guide. One place, so they cannot drift apart. */
export const snippet = (app: string, key: string) => `<script src="${app}/widget.js" data-key="${key}" async></script>`;
export const button = (product = 'shirt-104') => `<button data-body-id-tryon\n  data-product-id="${product}"\n  data-colour="Navy"\n  data-size="M"></button>`;
export const onReturn = `document.addEventListener('bodyid:return', (event) => {\n  const { productId, size, colour } = event.detail;\n  // Preselect what the shopper decided on. Fields can be null.\n  selectSize(size);\n  selectColour(colour);\n});`;
export const exampleProducts = (website: string) => [{
  id: 'shirt-104', name: 'Oxford shirt', brand: 'Your brand', category: 'shirt', url: `${website.replace(/\/$/, '')}/products/shirt-104`, price: { amount: 59, currency: 'EUR' }, images: [], fit: 'regular', fabric: 'poplin',
  colours: [{ name: 'White', hex: '#f4f4f1' }, { name: 'Navy', hex: '#1f2a44' }],
  sizes: [{ label: 'S', garment: { chest: 51, length: 73, shoulder: 44, sleeve: 63 } }, { label: 'M', garment: { chest: 54, length: 75, shoulder: 45.5, sleeve: 64.5 } }, { label: 'L', garment: { chest: 58, length: 77, shoulder: 47.5, sleeve: 66 } }],
  styles: ['smart-casual', 'classic'], seasons: ['spring', 'autumn'],
}];
/** Readable JSON: short objects stay on one line. */
export const pretty = (v: unknown): string => JSON.stringify(v, null, 2).replace(/\{\n\s+([^{}]*?)\n\s+\}/g, (_, inner: string) => `{ ${inner.replace(/\n\s+/g, ' ')} }`).replace(/\[\n\s+([^[\]{}]*?)\n\s+\]/g, (_, inner: string) => `[${inner.replace(/\n\s+/g, ' ')}]`);
export const curl = (app: string, website: string) => `curl ${app}/api/v1/products \\\n  -H "Authorization: Bearer $BODYID_SECRET_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${pretty({ products: exampleProducts(website) })}'`;
