/**
 * Import 30 single keys from competitor Shopify catalogs (no pairs/packs).
 * Sources: bestkeysupply.com, uhs-hardware.com (+ americankeysupply/myremotekey when reachable).
 *
 * Usage:
 *   node scripts/bks-import-30-keys.mjs --dry-run
 *   node scripts/bks-import-30-keys.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { publishProductToOnlineStore, updateVariantPriceSku, STORE } from './bks-shopify-rest.mjs';
import {
  parseSpecsFromHtml,
  buildMainlandDescription,
  deriveSku,
} from './bks-mainland-content.mjs';
import {
  parseYmmEntries,
  ymmRow,
  rowKey,
  parseExistingCsv,
} from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.tmp-gql');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const LIMIT = 30;
const dryRun = process.argv.includes('--dry-run');

const TAG_MAINLAND = 'bks-mainland-ship';
const TAG_GAP = 'bks-gap-import';

const SOURCES = [
  { id: 'bestkeysupply', url: 'https://bestkeysupply.com/collections/all/products.json' },
  { id: 'uhs-hardware', url: 'https://uhs-hardware.com/collections/all/products.json' },
];

const PACK_RE =
  /\b(\d+\s*pack|pack\s*of\s*\d+|\bpair\b|\bpairs\b|\bset\s*of\b|\bkit\b|\bbundle\b|lot\s+of|\(2\)|\b2\s*pk\b|\bx2\b|\bduo\b|\btwin\b|\b\d+\s*x\s+\d|\b\d+\s*x\s*[a-z]|\bremote\s*&\s*key\s*set|key\s*&\s*remote\s*set|flip\s*key\s*set|\bwith\s*\d+\s*keys?\b|\b\d+\s*keys?\s*set)\b/i;
const SKIP_RE =
  /\b(lishi|keydiy|abrites|avdi|programmer|decoder\s*tool|pick\s*&\s*decoder|2-in-1|emulator|cable|jumper|transponder\s*chip\s*only|blank\s*key\s*only|shell\s*only|battery\s*only|button\s*pad\s*only|discontinued|autel|thinkcar|obd|diagnostic\s*scanner|tool\s*only|machine\b|machine\s*only)\b/i;
const KEY_RE =
  /\b(smart\s*key|remote\s*key|key\s*fob|proximity|push\s*to\s*start|flip\s*key|remote\s*head|transponder\s*key|keyless\s*entry|head\s*key|fobik|integrated\s*key)\b/i;

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP_DIR, `q-${id}.graphql`);
  const vPath = path.join(TMP_DIR, `v-${id}.json`);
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

function normalizeKey(title) {
  const t = (title || '').toLowerCase();
  const fcc = (t.match(/fcc[:\s#]*([a-z0-9-]+)/i) || [])[1];
  const pn = (t.match(/(?:pn|part\s*#?|oem)[:\s]*([a-z0-9-]+)/i) || [])[1];
  const nums = (t.match(/\b(19|20)\d{2}(?:\s*-\s*(19|20)\d{2})?\b/g) || []).join('-');
  const make =
    /\b(toyota|honda|nissan|ford|bmw|mercedes|audi|lexus|acura|hyundai|kia|jeep|dodge|chevrolet|gmc|cadillac|volvo|subaru|mazda|mitsubishi|infiniti|porsche|land rover|jaguar|buick|chrysler|ram|lincoln|genesis|saturn|scion|mini)\b/i.exec(
      t
    );
  return [fcc, pn, make?.[0], nums].filter(Boolean).join('|');
}

function isSingleKeyProduct(p) {
  const t = p.title || '';
  if (!t || t.length < 12) return false;
  if (PACK_RE.test(t)) return false;
  if (SKIP_RE.test(t)) return false;
  if (!KEY_RE.test(t) && !/\b(19|20)\d{2}/.test(t)) return false;
  if ((p.variants || []).length > 1) return false;
  const v = p.variants?.[0];
  if (v?.title && PACK_RE.test(v.title)) return false;
  return true;
}

function scoreCandidate(p) {
  let s = 0;
  const t = p.title || '';
  const html = p.body_html || '';
  if (KEY_RE.test(t)) s += 8;
  if (/\b(19|20)\d{2}/.test(t)) s += 10;
  if (/fcc/i.test(t) || /fcc/i.test(html)) s += 8;
  if (/compatibility/i.test(html)) s += 15;
  if (p.images?.[0]?.src) s += 5;
  const price = Number(p.variants?.[0]?.price || 0);
  if (price >= 15 && price <= 400) s += 6;
  if (html.includes('<tr')) s += 5;
  return s;
}

function slugify(s, sourceId) {
  const base =
    'gap-' +
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 72);
  return sourceId === 'uhs-hardware' ? base : base;
}

async function fetchCompetitorProducts(baseUrl) {
  const all = [];
  for (let page = 1; page <= 55; page++) {
    const url = `${baseUrl}?limit=250&page=${page}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'BKS-Import/1.0' },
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

function loadOurCatalog() {
  const keys = new Set();
  const handles = new Set();
  let cursor = null;
  for (let i = 0; i < 30; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100${after}) {
        pageInfo { hasNextPage endCursor }
        nodes { title handle tags }
      }
    }`);
    for (const p of data.products.nodes) {
      keys.add(normalizeKey(p.title));
      handles.add(p.handle);
      if ((p.tags || []).includes(TAG_MAINLAND)) keys.add(`handle:${p.handle}`);
    }
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return { keys, handles };
}

async function createProduct(p, sourceId, locationId) {
  const title = p.title.trim();
  let handle = slugify(p.handle || title, sourceId);
  if (handle.length < 8) handle = slugify(title, sourceId);
  const specs = parseSpecsFromHtml(p.body_html || '');
  const desc = buildMainlandDescription(title, specs);
  const price = String(p.variants?.[0]?.price || '0.00');
  const sku = deriveSku(p.variants?.[0]?.sku, specs, handle);
  const img = p.images?.[0]?.src;
  const tags = [TAG_MAINLAND, TAG_GAP, 'Aftermarket', `source-${sourceId}`];

  const created = shopifyGql(
    `mutation ProductCreate($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
      productCreate(product: $product, media: $media) {
        product { id handle title variants(first: 1) { nodes { id inventoryItem { id } } } }
        userErrors { field message }
      }
    }`,
    {
      product: { title, handle, descriptionHtml: desc, tags, status: 'ACTIVE' },
      media: img ? [{ originalSource: img, mediaContentType: 'IMAGE' }] : null,
    }
  );
  const createErrs = created.productCreate?.userErrors || [];
  if (createErrs.length) throw new Error(`${title}: ${JSON.stringify(createErrs)}`);

  const product = created.productCreate.product;
  const variant = product.variants.nodes[0];
  if (!variant?.id) throw new Error(`${title}: no variant`);

  const updated = shopifyGql(
    `mutation VariantBulk($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        userErrors { field message }
      }
    }`,
    {
      productId: product.id,
      variants: [{ id: variant.id, price, inventoryPolicy: 'CONTINUE' }],
    }
  );
  const updErrs = updated.productVariantsBulkUpdate?.userErrors || [];
  if (updErrs.length) throw new Error(`${title}: ${JSON.stringify(updErrs)}`);

  try {
    await updateVariantPriceSku(variant.id, { price, sku });
  } catch (_) {}

  if (sku && variant.inventoryItem?.id) {
    try {
      shopifyGql(
        `mutation Sku($id: ID!, $input: InventoryItemInput!) {
          inventoryItemUpdate(id: $id, input: $input) { userErrors { message } }
        }`,
        { id: variant.inventoryItem.id, input: { sku } }
      );
    } catch (_) {}
  }

  if (locationId && variant.inventoryItem?.id) {
    try {
      shopifyGql(
        `mutation InvSet($input: InventorySetQuantitiesInput!) {
          inventorySetQuantities(input: $input) { userErrors { message } }
        }`,
        {
          input: {
            name: 'available',
            reason: 'correction',
            ignoreCompareQuantity: true,
            quantities: [{ inventoryItemId: variant.inventoryItem.id, locationId, quantity: 0 }],
          },
        }
      );
    } catch (_) {}
  }

  try {
    await publishProductToOnlineStore(product.id);
  } catch (_) {}

  return { ...product, descriptionHtml: desc, sourceId, competitorTitle: title };
}

function appendYmmToCsv(createdProducts) {
  const { header, rows } = parseExistingCsv(fs.readFileSync(CSV_PATH, 'utf8'));
  let added = 0;
  const report = [];

  for (const p of createdProducts) {
    const ymmList = parseYmmEntries(p.title, p.descriptionHtml || '');
    if (!ymmList.length) {
      report.push({ handle: p.handle, ymm: [], note: 'no-ymm' });
      continue;
    }
    const fitment = [];
    for (const { make, model, year } of ymmList) {
      if (/fitment summary/i.test(model)) continue;
      const key = rowKey(make, model, year);
      const line = ymmRow(make, model, year, p.handle);
      if (!rows.has(key)) added++;
      rows.set(key, line);
      fitment.push(`${make} ${model} ${year}`);
    }
    report.push({ handle: p.handle, ymm: [...new Set(fitment)].slice(0, 6) });
  }

  fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
  return { added, report, total: rows.size };
}

function addEasysearchTags(handles) {
  for (const handle of handles) {
    const data = shopifyGql(`{
      productByHandle(handle: "${handle}") { id handle tags }
    }`);
    const p = data.productByHandle;
    if (!p) continue;
    const tags = (p.tags || []).map((t) => t.trim()).filter(Boolean);
    if (tags.includes(handle)) continue;
    shopifyGql(
      `mutation ($input: ProductInput!) {
        productUpdate(input: $input) { product { handle } userErrors { message } }
      }`,
      { input: { id: p.id, tags: [...tags, handle].join(', ') } }
    );
  }
}

async function main() {
  console.log('Loading our catalog...');
  const ours = loadOurCatalog();

  const seenImport = new Set();
  const candidates = [];

  for (const src of SOURCES) {
    console.log(`Fetching ${src.id}...`);
    const batch = await fetchCompetitorProducts(src.url);
    console.log(`  ${batch.length} products`);
    for (const p of batch) {
      if (!isSingleKeyProduct(p)) continue;
      const key = normalizeKey(p.title);
      if (!key || key.length < 4) continue;
      if (ours.keys.has(key) || seenImport.has(key)) continue;
      seenImport.add(key);
      candidates.push({ ...p, _source: src.id, _key: key, _score: scoreCandidate(p) });
    }
  }

  const perSource = Object.fromEntries(SOURCES.map((s) => [s.id, []]));
  for (const c of candidates) perSource[c._source].push(c);
  for (const list of Object.values(perSource)) list.sort((a, b) => b._score - a._score);

  const half = Math.ceil(LIMIT / SOURCES.length);
  const batch = [];
  for (const src of SOURCES) {
    batch.push(...(perSource[src.id] || []).slice(0, half));
  }
  if (batch.length < LIMIT) {
    const picked = new Set(batch.map((p) => p._key));
    const rest = candidates
      .filter((p) => !picked.has(p._key))
      .sort((a, b) => b._score - a._score);
    batch.push(...rest.slice(0, LIMIT - batch.length));
  }
  const finalBatch = batch.slice(0, LIMIT);
  console.log(
    `Candidates: ${candidates.length}, importing: ${finalBatch.length}`,
    `(${SOURCES.map((s) => `${s.id}:${finalBatch.filter((p) => p._source === s.id).length}`).join(', ')})`
  );

  if (!finalBatch.length) {
    console.log('Nothing to import.');
    return;
  }

  if (dryRun) {
    finalBatch.forEach((p, i) =>
      console.log(`${i + 1}. [${p._source}] ${p.title.slice(0, 85)} (score ${p._score})`)
    );
    return;
  }

  let locationId = null;
  try {
    const loc = shopifyGql('{ locations(first: 1) { nodes { id } } }');
    locationId = loc.locations.nodes[0]?.id;
  } catch (_) {}

  const created = [];
  for (const p of finalBatch) {
    try {
      let handle = slugify(p.handle || p.title, p._source);
      if (ours.handles.has(handle)) handle = `${handle}-${p._source.split('-')[0]}`.slice(0, 80);
      const product = await createProduct({ ...p, handle: handle.replace(/^gap-/, '') }, p._source, locationId);
      ours.keys.add(p._key);
      ours.handles.add(product.handle);
      created.push(product);
      console.log('[created]', product.handle, '←', p._source);
      await new Promise((r) => setTimeout(r, 500));
    } catch (e) {
      console.error('[skip]', p.title.slice(0, 70), e.message);
    }
  }

  console.log(`Created ${created.length}/${finalBatch.length}`);

  if (!created.length) return;

  const { added, report, total } = appendYmmToCsv(created);
  console.log(`YMM CSV: +${added} new keys, ${total} total rows`);

  console.log('Adding EasySearch filter tags...');
  addEasysearchTags(created.map((p) => p.handle));

  console.log('Pushing CSV to theme', THEME_ID);
  execSync(
    `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
    { stdio: 'inherit', encoding: 'utf8' }
  );

  const reportPath = path.join(__dirname, 'data', 'import-30-keys-report.json');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(
    reportPath,
    JSON.stringify(
      {
        created: created.map((p) => ({ handle: p.handle, title: p.title, source: p.sourceId })),
        ymm: report,
      },
      null,
      2
    ),
    'utf8'
  );
  console.log('Report:', reportPath);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
