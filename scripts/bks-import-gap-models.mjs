/**
 * Import gap keys for additional models on existing makes (Alfa Giulia/Stelvio, Genesis GV70/G90).
 *   node scripts/bks-import-gap-models.mjs --dry-run
 *   node scripts/bks-import-gap-models.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { publishProductToOnlineStore, STORE } from './bks-shopify-rest.mjs';
import {
  parseSpecsFromHtml,
  buildMainlandDescription,
  buildCatalogTitle,
} from './bks-mainland-content.mjs';
import {
  ymmRow,
  rowKey,
  parseExistingCsv,
  sanitizeFitmentModel,
} from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.tmp-gql');
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const dryRun = process.argv.includes('--dry-run');

const TAG_MAINLAND = 'bks-mainland-ship';
const TAG_GAP = 'bks-gap-import';
const BAD_IMG = /coming.?soon|bestkeysupply|best\s*key\s*supply|placeholder/i;

const yr = (a, b) => {
  const o = [];
  for (let y = a; y <= b; y++) o.push(y);
  return o;
};

/** source id + competitor handle + explicit base-model fitment (no trims) */
const PICKS = [
  {
    source: 'bestkeysupply',
    handle: 'alfa-romeo-giulia-5-button-kr5alfa434',
    fitment: [
      { make: 'Alfa Romeo', model: 'Giulia', years: yr(2017, 2022) },
      { make: 'Alfa Romeo', model: 'Stelvio', years: yr(2017, 2022) },
    ],
  },
  {
    source: 'bestkeysupply',
    handle: 'alfa-romeo-giulia-5button-remote-kr5alfa434-aftermarket-bks2262',
    fitment: [{ make: 'Alfa Romeo', model: 'Giulia', years: yr(2023, 2024) }],
  },
  {
    source: 'bestkeysupply',
    handle: 'genesis-gv70-2022-8-buttons-smart-key-tq8fob4f35-95440ar011-oem2095',
    fitment: [{ make: 'Genesis', model: 'GV70', years: yr(2022, 2025) }],
  },
  {
    source: 'bestkeysupply',
    handle: 'genesis-g90-2022-2024-7button-smart-key-95440-t4120ph3-oem2178',
    fitment: [{ make: 'Genesis', model: 'G90', years: yr(2022, 2025) }],
  },
  {
    source: 'uhs-hardware',
    handle: '2019-2021-genesis-g70-g90-4-button-smart-key-pn-95440-g9000-tq8-fob-4f16-oem',
    fitment: [{ make: 'Genesis', model: 'G90', years: yr(2019, 2021) }],
  },
];

const SOURCES = {
  bestkeysupply: 'https://bestkeysupply.com/collections/all/products.json',
  'uhs-hardware': 'https://uhs-hardware.com/collections/all/products.json',
};

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP_DIR, `gm-${id}.graphql`);
  const vPath = path.join(TMP_DIR, `gm-${id}.json`);
  fs.writeFileSync(qPath, query.trim());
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
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80)
  );
}

function loadOurKeys() {
  const keys = new Set();
  const handles = new Set();
  let cursor = null;
  for (let i = 0; i < 35; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100${after}) {
        pageInfo { hasNextPage endCursor }
        nodes { title handle }
      }
    }`);
    for (const p of data.products.nodes) {
      handles.add(p.handle);
      const fcc = (p.title.match(/FCC[:\s]*([A-Z0-9-]+)/i) || [])[1];
      if (fcc) keys.add(fcc.toUpperCase());
    }
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return { keys, handles };
}

async function fetchAll(url) {
  const all = [];
  for (let page = 1; page <= 40; page++) {
    const res = await fetch(`${url}?limit=250&page=${page}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) break;
    const data = await res.json();
    const batch = data.products || [];
    if (!batch.length) break;
    all.push(...batch);
    if (batch.length < 250) break;
  }
  return all;
}

async function loadCatalog() {
  const bySource = {};
  for (const [id, url] of Object.entries(SOURCES)) {
    console.log('Loading', id);
    const products = await fetchAll(url);
    bySource[id] = new Map(products.map((p) => [p.handle, p]));
  }
  return bySource;
}

async function createProduct(p, sourceId, fitment) {
  const specs = parseSpecsFromHtml(p.body_html || '');
  const title = buildCatalogTitle(p.title.trim(), specs);
  const handle = slugify(p.handle || p.title);
  const ymmList = fitment.flatMap((g) =>
    g.years.map((year) => ({ make: g.make, model: g.model, year }))
  );
  const desc = buildMainlandDescription(title, specs, ymmList);
  const img = p.images?.[0]?.src;
  if (!img || BAD_IMG.test(img)) throw new Error('no clean image');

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
        descriptionHtml: desc,
        tags: [TAG_MAINLAND, TAG_GAP, handle, `source-${sourceId}`].join(', '),
        status: 'ACTIVE',
      },
      media: [{ originalSource: img, mediaContentType: 'IMAGE' }],
    }
  );
  const errs = created.productCreate?.userErrors || [];
  if (errs.length) throw new Error(JSON.stringify(errs));
  const product = created.productCreate.product;
  const variant = product.variants.nodes[0];
  const price = String(p.variants?.[0]?.price || '0.00');
  shopifyGql(
    `mutation ($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        userErrors { message }
      }
    }`,
    { productId: product.id, variants: [{ id: variant.id, price, inventoryPolicy: 'CONTINUE' }] }
  );
  try {
    await publishProductToOnlineStore(product.id);
  } catch (_) {}
  return { handle: product.handle, catalogTitle: title, ymmList, sourceId };
}

function appendCsv(created) {
  const { header, rows } = parseExistingCsv(fs.readFileSync(CSV_PATH, 'utf8'));
  let added = 0;
  for (const p of created) {
    for (const { make, model, year } of p.ymmList) {
      const m = sanitizeFitmentModel(model, make) || model;
      rows.set(rowKey(make, m, year), ymmRow(make, m, year, p.handle));
      added++;
    }
  }
  fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
  return added;
}

async function main() {
  const ours = loadOurKeys();
  const catalogs = await loadCatalog();
  const plan = [];
  const fccSeen = new Set(ours.keys);

  for (const pick of PICKS) {
    const cat = catalogs[pick.source];
    const p = cat?.get(pick.handle);
    if (!p) {
      console.warn('[missing catalog]', pick.source, pick.handle);
      continue;
    }
    const gapHandle = slugify(p.handle || p.title);
    if (ours.handles.has(gapHandle)) {
      console.log('[exists]', gapHandle);
      continue;
    }
    const fcc = (p.title.match(/fcc[:\s#]*([a-z0-9-]+)/i) || [])[1];
    const fccUp = (fcc || pick.skipIfFcc || '').toUpperCase();
    const extraYearsOnly = pick.fitment.every(
      (f) => f.years.length && Math.min(...f.years) >= 2023
    );
    if (fccUp && fccSeen.has(fccUp) && !extraYearsOnly) {
      console.log('[skip dup fcc]', pick.handle, fccUp);
      continue;
    }
    const img = p.images?.[0]?.src;
    if (!img || BAD_IMG.test(img)) {
      console.warn('[no image]', pick.handle);
      continue;
    }
    plan.push({ pick, product: p, gapHandle, fccUp: fcc ? fcc.toUpperCase() : '' });
    if (fccUp && !extraYearsOnly) fccSeen.add(fccUp);
  }

  console.log(`Plan: import ${plan.length} products`);
  for (const { pick, product, gapHandle } of plan) {
    const models = pick.fitment.map((f) => `${f.model} ${f.years[0]}-${f.years[f.years.length - 1]}`).join('; ');
    console.log(`  ${gapHandle} <- ${product.title.slice(0, 65)} [${models}]`);
  }

  if (dryRun || !plan.length) return;

  const created = [];
  for (const { pick, product, gapHandle, fccUp } of plan) {
    try {
      const p = await createProduct(product, pick.source, pick.fitment);
      created.push(p);
      if (fccUp) fccSeen.add(fccUp);
      console.log('[created]', p.handle);
      await new Promise((r) => setTimeout(r, 500));
    } catch (e) {
      console.warn('[fail]', gapHandle, e.message?.slice(0, 120));
    }
  }

  const added = appendCsv(created);
  console.log(`CSV +${added} rows`);
  execSync(
    `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
    { stdio: 'inherit', encoding: 'utf8', timeout: 120000 }
  );
  fs.writeFileSync(
    path.join(__dirname, 'data', 'import-gap-models-report.json'),
    JSON.stringify({ created }, null, 2),
    'utf8'
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
