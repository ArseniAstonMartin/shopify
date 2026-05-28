/**
 * Draft/delete products with no images (empty grid cards).
 * Usage: node scripts/bks-remove-noimage-products.mjs --dry-run
 */
import { getAccessToken, STORE, API_VERSION } from './bks-shopify-rest.mjs';

const dryRun = process.argv.includes('--dry-run');
const token = getAccessToken();

async function listProducts() {
  const out = [];
  let url = `https://${STORE}/admin/api/${API_VERSION}/products.json?limit=250`;
  while (url) {
    const res = await fetch(url, { headers: { 'X-Shopify-Access-Token': token } });
    const j = await res.json();
    out.push(...(j.products || []));
    const link = res.headers.get('link') || '';
    const m = link.match(/<([^>]+)>;\s*rel="next"/);
    url = m ? m[1] : null;
  }
  return out;
}

const products = await listProducts();
const noImage = products.filter((p) => !p.images || p.images.length === 0);
const noTitle = products.filter((p) => !(p.title || '').trim());

console.log(`Total: ${products.length}, no image: ${noImage.length}, no title: ${noTitle.length}`);
const toRemove = [...new Map([...noImage, ...noTitle].map((p) => [p.id, p])).values()];
toRemove.forEach((p) => console.log(` - ${p.id} ${p.handle} "${(p.title || '').slice(0, 60)}"`));

if (dryRun) process.exit(0);

for (const p of toRemove) {
  const res = await fetch(`https://${STORE}/admin/api/${API_VERSION}/products/${p.id}.json`, {
    method: 'DELETE',
    headers: { 'X-Shopify-Access-Token': token },
  });
  console.log(res.ok ? `Deleted ${p.handle}` : `FAIL ${p.handle} ${res.status}`);
}
