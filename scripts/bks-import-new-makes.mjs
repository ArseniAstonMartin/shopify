/**
 * Import a few keys for brand-new makes (Genesis, Rivian, Polestar, Alfa Romeo).
 *   node scripts/bks-import-new-makes.mjs --dry-run
 *   node scripts/bks-import-new-makes.mjs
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
  deriveSku,
} from './bks-mainland-content.mjs';
import {
  parseYmmForGapProduct,
  consolidateFitmentEntries,
  ymmRow,
  rowKey,
  parseExistingCsv,
  parseCsvLine,
  cleanField,
  sanitizeFitmentModel,
} from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.tmp-gql');
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const dryRun = process.argv.includes('--dry-run');
const LIMIT = Number(process.env.BKS_NEW_MAKE_LIMIT || 5);

/** Rivian/Polestar not in BKS/UHS catalogs — import available new brands only */
const TARGET_MAKES = ['Genesis', 'Alfa Romeo'];
const TAG_MAINLAND = 'bks-mainland-ship';
const TAG_GAP = 'bks-gap-import';

const SOURCES = [
  { id: 'bestkeysupply', url: 'https://bestkeysupply.com/collections/all/products.json' },
  { id: 'uhs-hardware', url: 'https://uhs-hardware.com/collections/all/products.json' },
];

const PACK_RE = /\b(\d+\s*pack|pack\s*of\s*\d+|\bpair\b|\bset\s*of\b)\b/i;
const SKIP_RE =
  /\b(lishi|abrites|avdi|emulator|cable|shell\s*only|battery\s*only|programmer|discontinued)\b/i;
const KEY_RE = /\b(smart\s*key|remote\s*key|key\s*fob|proximity|flip\s*key|remote\s*head|keyless\s*entry)\b/i;
const BAD_IMG = /coming.?soon|bestkeysupply|best\s*key\s*supply|placeholder/i;

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP_DIR, `nm-${id}.graphql`);
  const vPath = path.join(TMP_DIR, `nm-${id}.json`);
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

function loadStoreMakes() {
  const makes = new Set();
  for (const line of fs.readFileSync(CSV_PATH, 'utf8').split(/\r?\n/).slice(1)) {
    const m = line.match(/^([^,]+),/);
    if (m) makes.add(m[1]);
  }
  return makes;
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

function detectTargetMake(text) {
  const low = String(text || '').toLowerCase();
  for (const make of TARGET_MAKES) {
    if (low.includes(make.toLowerCase())) return make;
  }
  if (/\balfa\s+romeo\b/i.test(low)) return 'Alfa Romeo';
  return null;
}

function manualFitment(make, title) {
  const yrs = (a, b) => {
    const o = [];
    for (let y = a; y <= b; y++) o.push(y);
    return o;
  };
  const y = title.match(/(19|20)\d{2}(?:\s*-\s*((19|20)\d{2}))?/);
  if (!y) return [];
  const start = Number(y[0].slice(0, 4));
  const end = y[2] ? Number(y[2]) : start;
  const years = yrs(start, end);

  const models = {
    Genesis: ['G70', 'G80', 'G90', 'GV70', 'GV80'],
    Rivian: ['R1T', 'R1S'],
    Polestar: ['Polestar 2', '2'],
    'Alfa Romeo': ['Giulia', 'Stelvio', 'Tonale'],
  };
  const list = models[make] || [];
  for (const model of list) {
    if (title.toLowerCase().includes(model.toLowerCase().replace(/\s+/, ''))) {
      return [{ make, model: model === '2' ? 'Polestar 2' : model, years }];
    }
  }
  if (make === 'Genesis' && /gv70/i.test(title)) return [{ make, model: 'GV70', years }];
  if (make === 'Genesis' && /gv80/i.test(title)) return [{ make, model: 'GV80', years }];
  if (make === 'Genesis' && /g70/i.test(title)) return [{ make, model: 'G70', years }];
  if (make === 'Genesis' && /g80/i.test(title)) return [{ make, model: 'G80', years }];
  if (make === 'Rivian' && /r1t/i.test(title)) return [{ make, model: 'R1T', years }];
  if (make === 'Rivian' && /r1s/i.test(title)) return [{ make, model: 'R1S', years }];
  if (make === 'Polestar' && /polestar\s*2|ps2/i.test(title))
    return [{ make, model: 'Polestar 2', years }];
  if (make === 'Alfa Romeo' && /giulia/i.test(title)) return [{ make, model: 'Giulia', years }];
  if (make === 'Alfa Romeo' && /stelvio/i.test(title)) return [{ make, model: 'Stelvio', years }];
  if (make === 'Alfa Romeo' && /mito/i.test(title)) return [{ make, model: 'Mito', years }];
  if (make === 'Alfa Romeo' && /giulietta/i.test(title)) return [{ make, model: 'Giulietta', years }];
  if (make === 'Genesis' && /gv60/i.test(title)) return [{ make, model: 'GV60', years }];
  if (make === 'Genesis' && /g90/i.test(title)) return [{ make, model: 'G90', years }];
  return [];
}

async function fetchProducts(url) {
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

async function createProduct(p, sourceId) {
  const specs = parseSpecsFromHtml(p.body_html || '');
  const title = buildCatalogTitle(p.title.trim(), specs);
  const handle = slugify(p.handle || p.title);
  const make = detectTargetMake(`${p.title} ${p.body_html || ''}`);
  let fitment = manualFitment(make, title);
  if (!fitment.length) {
    const ymm = consolidateFitmentEntries(
      parseYmmForGapProduct(title, p.body_html || '', handle)
    );
    fitment = [];
    const byModel = new Map();
    for (const r of ymm) {
      if (!TARGET_MAKES.includes(r.make)) continue;
      const k = `${r.make}|${r.model}`;
      if (!byModel.has(k)) byModel.set(k, { make: r.make, model: r.model, years: [] });
      byModel.get(k).years.push(r.year);
    }
    fitment = [...byModel.values()];
  }
  const ymmList = fitment.flatMap((g) => g.years.map((year) => ({ make: g.make, model: g.model, year })));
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
        tags: [TAG_MAINLAND, TAG_GAP, 'Aftermarket', `source-${sourceId}`].join(', '),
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
  return { ...product, catalogTitle: title, competitorHtml: p.body_html || '', ymmList, sourceId };
}

function appendCsv(created) {
  const { header, rows } = parseExistingCsv(fs.readFileSync(CSV_PATH, 'utf8'));
  let added = 0;
  for (const p of created) {
    for (const { make, model, year } of p.ymmList) {
      const m = sanitizeFitmentModel(model, make) || model;
      if (!m) continue;
      rows.set(rowKey(make, m, year), ymmRow(make, m, year, p.handle));
      added++;
    }
  }
  fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
  return added;
}

async function main() {
  const storeMakes = loadStoreMakes();
  const ours = loadOurKeys();
  const missingMakes = TARGET_MAKES.filter((m) => !storeMakes.has(m));
  console.log('Makes to add:', missingMakes.join(', ') || '(all present)');

  const candidates = [];
  for (const src of SOURCES) {
    console.log('Scanning', src.id);
    const products = await fetchProducts(src.url);
    for (const p of products) {
      const text = `${p.title} ${p.body_html || ''}`;
      if (PACK_RE.test(p.title) || SKIP_RE.test(text)) continue;
      if (!KEY_RE.test(p.title)) continue;
      const make = detectTargetMake(text);
      if (!make || storeMakes.has(make)) continue;
      const img = p.images?.[0]?.src;
      if (!img || BAD_IMG.test(img)) continue;
      const fcc = (p.title.match(/fcc[:\s#]*([a-z0-9-]+)/i) || [])[1];
      if (fcc && ours.keys.has(fcc.toUpperCase())) continue;
      const handle = slugify(p.handle || p.title);
      if (ours.handles.has(handle)) continue;
      if (!/(19|20)\d{2}/.test(p.title)) continue;
      candidates.push({ ...p, _make: make, _source: src.id, _handle: handle });
    }
  }

  const picked = [];
  const usedHandle = new Set();
  for (const make of TARGET_MAKES) {
    const c = candidates.find((x) => x._make === make && !usedHandle.has(x._handle));
    if (c) {
      picked.push(c);
      usedHandle.add(c._handle);
    }
  }
  for (const c of candidates) {
    if (picked.length >= LIMIT) break;
    if (usedHandle.has(c._handle)) continue;
    picked.push(c);
    usedHandle.add(c._handle);
  }

  console.log(`Found ${candidates.length} candidates, importing ${picked.length}`);
  for (const c of picked) {
    console.log(`  [${c._make}] ${c.title.slice(0, 70)} (${c._source})`);
  }

  if (dryRun || !picked.length) return;

  const created = [];
  for (const c of picked) {
    try {
      const p = await createProduct(c, c._source);
      created.push(p);
      console.log('[created]', p.handle, p.ymmList.map((r) => `${r.make} ${r.model} ${r.year}`).slice(0, 3).join('; '));
      await new Promise((r) => setTimeout(r, 500));
    } catch (e) {
      console.warn('[skip]', c._handle, e.message?.slice(0, 100));
    }
  }

  const added = appendCsv(created);
  console.log(`CSV +${added} rows`);
  execSync(
    `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
    { stdio: 'inherit', encoding: 'utf8', timeout: 120000 }
  );
  fs.writeFileSync(
    path.join(__dirname, 'data', 'import-new-makes-report.json'),
    JSON.stringify(
      { created: created.map((p) => ({ handle: p.handle, ymm: p.ymmList })) },
      null,
      2
    ),
    'utf8'
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
