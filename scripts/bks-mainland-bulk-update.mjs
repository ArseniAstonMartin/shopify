/**
 * Refresh all bks-mainland-ship products: competitor prices, SKU, rewritten descriptions.
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  parseSpecsFromHtml,
  buildMainlandDescription,
  deriveSku,
  competitorHandleFromOurs,
  fitmentRowsFromCsv,
} from './bks-mainland-content.mjs';
import { parseYmmEntries } from './bks-mainland-ymm.mjs';
import { updateVariantPriceSku } from './bks-shopify-rest.mjs';

const STORE = 's1zifj-t0.myshopify.com';
const SOURCE_URL = 'https://bestkeysupply.com/collections/all/products.json';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const qPath = path.join(TMP, `q-${id}.graphql`);
  const vPath = path.join(TMP, `v-${id}.json`);
  fs.writeFileSync(qPath, query.trim());
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} --allow-mutations --json`,
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  );
  try {
    fs.unlinkSync(qPath);
    if (fs.existsSync(vPath)) fs.unlinkSync(vPath);
  } catch (_) {}
  const payload = JSON.parse(out);
  if (payload.errors?.length) throw new Error(JSON.stringify(payload.errors));
  return payload.data ?? payload;
}

async function fetchCompetitorMap() {
  const map = new Map();
  for (let page = 1; page <= 40; page++) {
    const res = await fetch(`${SOURCE_URL}?limit=250&page=${page}`);
    if (!res.ok) break;
    const data = await res.json();
    const batch = data.products || [];
    if (!batch.length) break;
    for (const p of batch) map.set(p.handle, p);
    if (batch.length < 250) break;
  }
  return map;
}

function listMainlandProducts() {
  const all = [];
  let cursor = null;
  for (let i = 0; i < 10; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100, query: "tag:bks-mainland-ship"${after}) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id handle title
          variants(first: 1) { nodes { id sku price } }
        }
      }
    }`);
    all.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return all;
}

const competitorMap = await fetchCompetitorMap();
console.log(`Competitor catalog: ${competitorMap.size} products`);

const csvPath = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const csvText = fs.existsSync(csvPath) ? fs.readFileSync(csvPath, 'utf8') : '';

const ours = listMainlandProducts();
console.log(`Updating ${ours.length} mainland products...`);

let ok = 0;
for (const p of ours) {
  const compHandle = competitorHandleFromOurs(p.handle);
  const comp = competitorMap.get(compHandle);
  const specs = comp ? parseSpecsFromHtml(comp.body_html || '') : {};
  const fromCsv = csvText ? fitmentRowsFromCsv(csvText, p.handle) : [];
  const fromParse = parseYmmEntries(p.title, '');
  const fitmentMap = new Map();
  for (const r of [...fromCsv, ...fromParse]) fitmentMap.set(`${r.make}|${r.model}|${r.year}`, r);
  const desc = buildMainlandDescription(p.title, specs, [...fitmentMap.values()]);
  const price = comp?.variants?.[0]?.price || p.variants?.nodes?.[0]?.price || '0.00';
  const sku = deriveSku(comp?.variants?.[0]?.sku, specs, p.handle);
  const variantId = p.variants?.nodes?.[0]?.id;

  const tags = ['bks-mainland-ship', 'bks-gap-import', 'Aftermarket'];

  try {
    const upd = shopifyGql(
      `mutation ProductUpdate($input: ProductInput!) {
        productUpdate(input: $input) {
          product { id handle }
          userErrors { field message }
        }
      }`,
      {
        input: {
          id: p.id,
          descriptionHtml: desc,
          tags,
        },
      }
    );
    const errs = upd.productUpdate?.userErrors || [];
    if (errs.length) throw new Error(JSON.stringify(errs));

    if (variantId) {
      await updateVariantPriceSku(variantId, { price, sku });
      try {
        shopifyGql(
          `mutation VariantBulk($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
            productVariantsBulkUpdate(productId: $productId, variants: $variants) {
              userErrors { field message }
            }
          }`,
          {
            productId: p.id,
            variants: [{ id: variantId, inventoryPolicy: 'CONTINUE' }],
          }
        );
      } catch (_) {}
    }

    console.log('[ok]', p.handle, `$${price}`, sku);
    ok++;
    await new Promise((r) => setTimeout(r, 400));
  } catch (e) {
    console.warn('[fail]', p.handle, e.message?.slice(0, 120));
  }
}

console.log(`Done: ${ok}/${ours.length} updated.`);
