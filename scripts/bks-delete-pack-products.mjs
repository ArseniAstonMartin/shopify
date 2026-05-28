/**
 * Delete products sold as pairs/packs/sets (not single keys).
 * Usage: node scripts/bks-delete-pack-products.mjs --dry-run
 *        node scripts/bks-delete-pack-products.mjs
 */
import { getAccessToken, STORE, API_VERSION } from './bks-shopify-rest.mjs';

const dryRun = process.argv.includes('--dry-run');
const PACK_RE =
  /\b(2\s*[- ]?\s*pack|two\s*pack|pair\s+of|set\s+of|pack\s+of\s*\d|\d+\s*pack\b|twin\s+pack|double\s+pack|2x\s+|2\s*pc[s]?\b|2\s*key[s]?\s+set)\b/i;

async function graphql(query, variables = {}) {
  const token = getAccessToken();
  const res = await fetch(`https://${STORE}/admin/api/2024-10/graphql.json`, {
    method: 'POST',
    headers: {
      'X-Shopify-Access-Token': token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors?.length) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

async function listAllProducts() {
  const out = [];
  let cursor = null;
  for (;;) {
    const data = await graphql(
      `query ($cursor: String) {
        products(first: 100, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          nodes { id title handle tags status }
        }
      }`,
      { cursor }
    );
    out.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return out;
}

async function deleteProduct(id) {
  const token = getAccessToken();
  const numericId = id.split('/').pop();
  const res = await fetch(`https://${STORE}/admin/api/${API_VERSION}/products/${numericId}.json`, {
    method: 'DELETE',
    headers: { 'X-Shopify-Access-Token': token },
  });
  if (!res.ok) throw new Error(`DELETE ${numericId}: ${res.status} ${await res.text()}`);
}

const products = await listAllProducts();
const toDelete = products.filter((p) => PACK_RE.test(p.title || ''));

console.log(`Scanned ${products.length} products, ${toDelete.length} pack/pair matches`);
toDelete.forEach((p) => console.log(` - [${p.status}] ${p.title} (${p.handle})`));

if (dryRun) {
  console.log('Dry run — no deletions.');
  process.exit(0);
}

for (const p of toDelete) {
  await deleteProduct(p.id);
  console.log('Deleted:', p.handle);
}

console.log('Done.');
