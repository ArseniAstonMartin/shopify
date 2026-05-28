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

const PICKS = [
  {
    source: 'uhs-hardware',
    sourceHandle: '1998-2005-porsche-911-boxster-2-button-remote-head-key-pn-986-637-243-04-ltqtxf315p3-oem',
    fitment: [
      ...years(1998, 2005).map((year) => ({ make: 'Porsche', model: '911', year })),
      ...years(1998, 2005).map((year) => ({ make: 'Porsche', model: 'Boxster', year })),
    ],
  },
  {
    source: 'uhs-hardware',
    sourceHandle: '1996-1999-cadillac-deville-4-button-keyless-entry-remote-pn-16196066-ab01602t-oem-refurb',
    fitment: years(1996, 1999).map((year) => ({ make: 'Cadillac', model: 'DeVille', year })),
  },
];

function years(a, b) {
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `final-${id}.graphql`);
  const vPath = path.join(TMP, `final-${id}.json`);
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
      .slice(0, 90)
  );
}

async function fetchSourceProduct(handle) {
  for (let page = 1; page <= 60; page++) {
    const res = await fetch(`${SOURCE_URL}?limit=250&page=${page}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) break;
    const data = await res.json();
    const product = (data.products || []).find((p) => p.handle === handle);
    if (product) return product;
    if ((data.products || []).length < 250) break;
  }
  throw new Error(`source product not found: ${handle}`);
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

async function importPick(pick) {
  const source = await fetchSourceProduct(pick.sourceHandle);
  if (/10\s*x|pack|shell|blade|emergency|universal|silicone cover/i.test(source.title)) {
    throw new Error(`rejected source title: ${source.title}`);
  }
  const handle = slugify(source.handle);
  if (productExists(handle)) return { handle, status: 'exists' };

  const specs = parseSpecsFromHtml(source.body_html || '');
  const title = buildCatalogTitle(source.title.trim(), specs);
  const img = source.images?.[0]?.src;
  if (!img || /coming.?soon|placeholder|bestkeysupply/i.test(img)) throw new Error('no clean image');
  const productInput = {
    title,
    handle,
    descriptionHtml: buildMainlandDescription(title, specs, pick.fitment),
    tags: ['bks-mainland-ship', 'bks-gap-import', handle, `source-${pick.source}`].join(', '),
    status: 'ACTIVE',
  };
  const created = shopifyGql(
    `mutation ($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
      productCreate(product: $product, media: $media) {
        product { id handle variants(first: 1) { nodes { id } } }
        userErrors { field message }
      }
    }`,
    { product: productInput, media: [{ originalSource: img, mediaContentType: 'IMAGE' }] }
  );
  const errs = created.productCreate?.userErrors || [];
  if (errs.length) throw new Error(JSON.stringify(errs));
  const product = created.productCreate.product;
  const variant = product.variants.nodes[0];
  shopifyGql(
    `mutation ($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } }
    }`,
    {
      productId: product.id,
      variants: [
        {
          id: variant.id,
          price: String(source.variants?.[0]?.price || '0.00'),
          inventoryPolicy: 'CONTINUE',
          inventoryItem: { sku: deriveSku(source.variants?.[0]?.sku, specs, handle) },
        },
      ],
    }
  );
  try {
    await publishProductToOnlineStore(product.id);
  } catch (_) {}
  return { handle: product.handle, title, status: 'created', csvAdded: appendCsv(product.handle, pick.fitment) };
}

const imported = [];
for (const pick of PICKS) {
  imported.push(await importPick(pick));
}
execSync(
  `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
  { stdio: 'inherit', encoding: 'utf8', timeout: 300000 }
);
fs.writeFileSync(
  path.join(__dirname, 'data', 'import-150-two-final-replacements-report.json'),
  JSON.stringify({ created: imported }, null, 2),
  'utf8'
);
console.log(JSON.stringify(imported, null, 2));
