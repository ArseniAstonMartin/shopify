/** Touch mainland products to bust Shopify page cache on PDPs. */
import { getAccessToken, STORE, API_VERSION } from './bks-shopify-rest.mjs';

const token = getAccessToken();
let url = `https://${STORE}/admin/api/${API_VERSION}/products.json?limit=250&tag=bks-mainland-ship`;
const products = [];

while (url) {
  const res = await fetch(url, { headers: { 'X-Shopify-Access-Token': token } });
  const j = await res.json();
  products.push(...(j.products || []));
  const link = res.headers.get('link');
  const next = link && link.match(/<([^>]+)>;\s*rel="next"/);
  url = next ? next[1] : null;
}

console.log('Touching', products.length, 'mainland products...');
for (const p of products) {
  const res = await fetch(`https://${STORE}/admin/api/${API_VERSION}/products/${p.id}.json`, {
    method: 'PUT',
    headers: {
      'X-Shopify-Access-Token': token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      product: { id: p.id, tags: p.tags },
    }),
  });
  if (!res.ok) console.error(p.handle, res.status);
  else console.log('OK', p.handle);
}
