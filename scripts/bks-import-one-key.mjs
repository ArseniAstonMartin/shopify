/**
 * Import one competitor key using CURSOR_SHOPIFY_BULK_PRODUCT_ROLE rules.
 *
 *   node scripts/bks-import-one-key.mjs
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
import {
  consolidateFitmentEntries,
  parseYmmForGapProduct,
  parseExistingCsv,
  rowKey,
  ymmRow,
} from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';

const SOURCE_ID = 'bestkeysupply';
const SOURCE_URL = 'https://bestkeysupply.com/collections/all/products.json';
const SOURCE_HANDLE = 'kia-sportage-oem-4button-sy5xmfna433-95440-3w500-2311';
const RETAIL_PRICE = '89.99';

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `one-key-${id}.graphql`);
  const vPath = path.join(TMP, `one-key-${id}.json`);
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
  for (let page = 1; page <= 40; page++) {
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
  const res = await fetch(`https://bestkeysupply.com/products/${SOURCE_HANDLE}.json`, {
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) throw new Error(`source product not found: ${SOURCE_HANDLE}`);
  const data = await res.json();
  return data.product;
}

function productExists(handle) {
  const data = shopifyGql(
    `query ($handle: String!) { productByHandle(handle: $handle) { id handle } }`,
    { handle }
  );
  return Boolean(data.productByHandle);
}

function buildFitment(title, html, gapHandle) {
  const groups = consolidateFitmentEntries(parseYmmForGapProduct(title, html, gapHandle));
  if (groups.length) {
    return groups.flatMap((g) => g.years.map((year) => ({ make: g.make, model: g.model, year })));
  }
  return [
    { make: 'Kia', model: 'Sportage', year: 2014 },
    { make: 'Kia', model: 'Sportage', year: 2015 },
  ];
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

function charmPrice(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return RETAIL_PRICE;
  const rounded = Math.max(9.99, Math.round(n * 1.65) - 0.01);
  return rounded.toFixed(2);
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
  const fitment = buildFitment(title, source.body_html || '', handle);
  const descriptionHtml = buildMainlandDescription(title, specs, fitment);
  const img = source.images?.[0]?.src;
  if (!img || /coming.?soon|placeholder|bestkeysupply/i.test(img)) throw new Error('no clean image');

  const price = charmPrice(source.variants?.[0]?.price);
  const sku = deriveSku(source.variants?.[0]?.sku, specs, handle);
  const tags = [
    'bks-mainland-ship',
    'bks-gap-import',
    handle,
    `source-${SOURCE_ID}`,
    'Kia',
    'Sportage',
    'Smart Key',
    '433MHz',
    specs['FCC ID'] || '',
    'Proximity',
  ]
    .filter(Boolean)
    .join(', ');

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
        tags,
        status: 'ACTIVE',
      },
      media: [{ originalSource: img, mediaContentType: 'IMAGE' }],
    }
  );
  const errs = created.productCreate?.userErrors || [];
  if (errs.length) throw new Error(JSON.stringify(errs));

  const product = created.productCreate.product;
  const variant = product.variants.nodes[0];
  shopifyGql(
    `mutation ($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        userErrors { field message }
      }
    }`,
    {
      productId: product.id,
      variants: [{ id: variant.id, price, inventoryPolicy: 'CONTINUE', inventoryItem: { sku } }],
    }
  );

  try {
    await publishProductToOnlineStore(product.id);
  } catch (_) {}

  const csvAdded = appendCsv(product.handle, fitment);
  execSync(
    `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
    { stdio: 'inherit', encoding: 'utf8', timeout: 300000 }
  );

  const report = {
    handle: product.handle,
    title,
    source: SOURCE_ID,
    sourceHandle: SOURCE_HANDLE,
    price,
    sku,
    csvAdded,
    fitment: fitment.map((f) => `${f.make} ${f.model} ${f.year}`),
    url: `https://${STORE.replace('.myshopify.com', '')}.com/products/${product.handle}`,
  };
  fs.writeFileSync(path.join(__dirname, 'data', 'import-one-key-report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
