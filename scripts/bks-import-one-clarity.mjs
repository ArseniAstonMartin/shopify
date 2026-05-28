/**
 * Import one clean replacement key for the 150-key batch.
 *
 *   node scripts/bks-import-one-clarity.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { publishProductToOnlineStore, STORE } from './bks-shopify-rest.mjs';
import {
  buildCatalogTitle,
  buildMainlandDescription,
  deriveSku,
  parseSpecsFromHtml,
} from './bks-mainland-content.mjs';
import { parseExistingCsv, rowKey, ymmRow } from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';

const SOURCE_URL = 'https://uhs-hardware.com/collections/all/products.json';
const SOURCE_ID = 'uhs-hardware';
const SOURCE_HANDLE =
  '2018-2020-honda-clarity-5-button-smart-key-pn-72147-trt-a11-kr5v2x-oem-refurb';

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `clarity-${id}.graphql`);
  const vPath = path.join(TMP, `clarity-${id}.json`);
  fs.writeFileSync(qPath, query.trim(), 'utf8');
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} --allow-mutations --json`,
    { encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }
  );
  try {
    fs.unlinkSync(qPath);
    if (fs.existsSync(vPath)) fs.unlinkSync(vPath);
  } catch (_) {}
  const payload = JSON.parse(out);
  if (payload.errors?.length) throw new Error(JSON.stringify(payload.errors));
  return payload.data ?? payload;
}

function slugify(s) {
  return (
    'gap-' +
    String(s)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80)
  );
}

async function fetchSourceProduct() {
  for (let page = 1; page <= 60; page++) {
    const res = await fetch(`${SOURCE_URL}?limit=250&page=${page}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) break;
    const data = await res.json();
    const product = (data.products || []).find((p) => p.handle === SOURCE_HANDLE);
    if (product) return product;
    if ((data.products || []).length < 250) break;
  }
  throw new Error(`source product not found: ${SOURCE_HANDLE}`);
}

function productExists(handle) {
  const data = shopifyGql(
    `query ($handle: String!) { productByHandle(handle: $handle) { id handle } }`,
    { handle }
  );
  return Boolean(data.productByHandle);
}

function appendCsv(handle, fitment) {
  const { header, rows } = parseExistingCsv(fs.readFileSync(CSV_PATH, 'utf8'));
  let added = 0;
  for (const r of fitment) {
    const key = rowKey(r.make, r.model, r.year);
    if (!rows.has(key)) added++;
    rows.set(key, ymmRow(r.make, r.model, r.year, handle));
  }
  fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
  return added;
}

async function main() {
  const source = await fetchSourceProduct();
  const handle = slugify(source.handle);
  if (productExists(handle)) {
    console.log('[exists]', handle);
    return;
  }

  const specs = parseSpecsFromHtml(source.body_html || '');
  const title = buildCatalogTitle(source.title.trim(), specs);
  const fitment = [2018, 2019, 2020].map((year) => ({
    make: 'Honda',
    model: 'Clarity',
    year,
  }));
  const descriptionHtml = buildMainlandDescription(title, specs, fitment);
  const img = source.images?.[0]?.src;
  if (!img || /coming.?soon|placeholder|bestkeysupply/i.test(img)) throw new Error('no clean image');

  const created = shopifyGql(
    `mutation ($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
      productCreate(product: $product, media: $media) {
        product { id handle variants(first: 1) { nodes { id } } }
        userErrors { field message }
      }
    }`,
    {
      product: {
        title,
        handle,
        descriptionHtml,
        tags: ['bks-mainland-ship', 'bks-gap-import', handle, `source-${SOURCE_ID}`].join(', '),
        status: 'ACTIVE',
      },
      media: [{ originalSource: img, mediaContentType: 'IMAGE' }],
    }
  );
  const errs = created.productCreate?.userErrors || [];
  if (errs.length) throw new Error(JSON.stringify(errs));

  const product = created.productCreate.product;
  const variant = product.variants.nodes[0];
  const price = String(source.variants?.[0]?.price || '0.00');
  const sku = deriveSku(source.variants?.[0]?.sku, specs, handle);
  shopifyGql(
    `mutation ($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        userErrors { field message }
      }
    }`,
    { productId: product.id, variants: [{ id: variant.id, price, inventoryPolicy: 'CONTINUE', inventoryItem: { sku } }] }
  );

  try {
    await publishProductToOnlineStore(product.id);
  } catch (_) {}

  const added = appendCsv(product.handle, fitment);
  execSync(
    `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
    { stdio: 'inherit', encoding: 'utf8', timeout: 300000 }
  );
  fs.writeFileSync(
    path.join(__dirname, 'data', 'import-150-final-clarity-report.json'),
    JSON.stringify({ created: [{ handle: product.handle, title, source: SOURCE_ID }], csvAdded: added }, null, 2),
    'utf8'
  );
  console.log('[created]', product.handle, 'csv+', added);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
