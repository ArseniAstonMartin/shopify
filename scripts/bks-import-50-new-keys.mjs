/**
 * Import 50+ new mainland keys from competitor catalogs.
 * Prioritizes make/model combos not yet in the store; skips duplicates.
 *
 *   node scripts/bks-import-50-new-keys.mjs --dry-run
 *   node scripts/bks-import-50-new-keys.mjs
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
  sanitizeFitmentModel,
  consolidateFitmentEntries,
  isValidModel as ymmIsValidModel,
  ymmRow,
  rowKey,
  parseExistingCsv,
  parseCsvLine,
  cleanField,
} from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.tmp-gql');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const LIMIT = Number(process.env.BKS_IMPORT_LIMIT || 150);
const dryRun = process.argv.includes('--dry-run');

const TAG_MAINLAND = 'bks-mainland-ship';
const TAG_GAP = 'bks-gap-import';

const SOURCES = [
  { id: 'bestkeysupply', url: 'https://bestkeysupply.com/collections/all/products.json' },
  { id: 'uhs-hardware', url: 'https://uhs-hardware.com/collections/all/products.json' },
  { id: 'myremotekey', url: 'https://myremotekey.com/collections/all/products.json' },
  { id: 'americankeysupply', url: 'https://americankeysupply.com/collections/all/products.json' },
];

const PACK_RE =
  /\b(\d+\s*pack|pack\s*of\s*\d+|\bpair\b|\bpairs\b|\bset\s*of\b|\bkit\b|\bbundle\b|lot\s+of|\(2\)|\b2\s*pk\b|\bx2\b|\bduo\b|\btwin\b|\b\d+\s*x\s+\d|\b\d+\s*x\s+(?:19|20)\d{2}|\bremote\s*&\s*key\s*set|key\s*&\s*remote\s*set|flip\s*key\s*set|\bwith\s*\d+\s*keys?\b|\b\d+\s*keys?\s*set)\b/i;
const SKIP_RE =
  /\b(lishi|keydiy|abrites|avdi|programmer|decoder\s*tool|pick\s*&\s*decoder|2-in-1|emulator|cable|jumper|transponder\s*chip\s*only|blank\s*key\s*only|shell\b|battery\s*only|button\s*pad\s*only|discontinued|autel|thinkcar|obd|diagnostic\s*scanner|tool\s*only|machine\b|machine\s*only|key\s*shell|universal\s*flip\s*key|instantly\s*reusable|transponder\s*key\s*shell|ignition\s*switch|switch\s*cylinder|vats\s*key\s*#|single-sided|double-sided|test\s*key\s*blade\s*only)\b/i;
const BAD_MODEL_RE =
  /\b(any|all|limited|shell|mhz|added|also\s+see|this\s+is|proximity|bladed|new|oem|for|pn|fcc|smart|remote|keyless|chip|head|eco\s+sport|class|standard|technology|package|cvt|l4|l5|not)\b/i;
const KEY_RE =
  /\b(smart\s*key|remote\s*key|key\s*fob|proximity|push\s*to\s*start|flip\s*key|remote\s*head|transponder\s*key|keyless\s*entry|head\s*key|fobik|integrated\s*key)\b/i;
const BAD_IMG = /coming.?soon|bestkeysupply|best\s*key\s*supply|placeholder/i;
const JUNK_MODEL_RE =
  /\bis split\b|without\s*(power|anti-theft)|\bonly\b|coupe\s*only|sedan\s*only|version\s*is|must\s*match|late\s+honda|and\s+honda|town\s*amp|benz\s+cl\b|most\s+models|\snon\b|\bhead\b|\bcard\b|\b\dbtn\b|\b7b\b|NCZ|M3M|MOZ|IYZ|IYDZ|NT\d|LX8|OSLOKA|YG0|YGO|HUFGM|HYQ|KR55|CWT|M3N|NBG|OHT|OUC|WAZ|SY5|TQ8|FCC|\b0EX|\b0SPT|cross\s*country|convertible\s*only|platinum\s*canadian|\bPN\b|^- -|\btoyota\s+toyota\b|\(4dr\)|\(2-door\)|hatchback|sedan|coupe|raptor|red\s*eye|grand\s*voyager|\*\*\*|[/*]/i;
const INVALID_MODEL_NAME_RE =
  /^(fem|gm|gmc|srt|town|jeep|dart|os|benz|cas|series|nt1|nt8|nt1-tx9|nt8-tx9|iyz|yg0g|hufig|osloka)$/i;
const EMERGENCY_ONLY_RE = /\bemergency\s*key\s*blade\b/i;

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
    /\b(toyota|honda|nissan|ford|bmw|mercedes|audi|lexus|acura|hyundai|kia|jeep|dodge|chevrolet|gmc|cadillac|volvo|subaru|mazda|mitsubishi|infiniti|porsche|land rover|jaguar|buick|chrysler|ram|lincoln|genesis|saturn|scion|mini|alfa|fiat|maserati|tesla|rivian|lucid|polestar)\b/i.exec(
      t
    );
  return [fcc, pn, make?.[0], nums].filter(Boolean).join('|');
}

function loadStoreMakeModels() {
  const pairs = new Set();
  const makes = new Set();
  for (const line of fs.readFileSync(CSV_PATH, 'utf8').split(/\r?\n/).slice(1)) {
    if (!line.trim()) continue;
    const parts = parseCsvLine(line);
    if (parts.length < 4) continue;
    const make = cleanField(parts[0]);
    const model = cleanField(parts[1]);
    if (!make || !model || /fitment summary/i.test(model)) continue;
    const sm = sanitizeFitmentModel(model, make) || model;
    pairs.add(`${make}|${sm}`);
    makes.add(make);
  }
  return { pairs, makes };
}

function isSingleKeyProduct(p) {
  const t = p.title || '';
  if (!t || t.length < 12) return false;
  if (PACK_RE.test(t)) return false;
  if (SKIP_RE.test(t)) return false;
  if (EMERGENCY_ONLY_RE.test(t) && !/\b(smart|remote\s*head|flip|proximity)\b/i.test(t)) return false;
  if (!KEY_RE.test(t) && !/\b(19|20)\d{2}/.test(t)) return false;
  if ((p.variants || []).length > 1) return false;
  const v = p.variants?.[0];
  if (v?.title && PACK_RE.test(v.title)) return false;
  return true;
}

function consolidatedPairs(catalogTitle, competitorHtml, handle) {
  const entries = cleanFitmentEntries(catalogTitle, competitorHtml, handle);
  const pairs = new Set();
  for (const e of entries) {
    pairs.add(`${e.make}|${e.model}`);
  }
  return { entries, pairs };
}

function cleanFitmentEntries(catalogTitle, competitorHtml, handle) {
  return consolidateFitmentEntries(
    parseYmmForGapProduct(catalogTitle, competitorHtml || '', handle)
  ).filter((e) => {
    const model = e.model?.replace(/\s+/g, ' ').trim();
    return (
      model &&
      ymmIsValidModel(model) &&
      !JUNK_MODEL_RE.test(model) &&
      !INVALID_MODEL_NAME_RE.test(model)
    );
  });
}

function countNewPairs(pairs, storeMm) {
  let n = 0;
  for (const pair of pairs) {
    if (!storeMm.pairs.has(pair)) n++;
  }
  return n;
}

function scoreCandidate(p, storeMm, storeMakes) {
  const specs = parseSpecsFromHtml(p.body_html || '');
  const catalogTitle = buildCatalogTitle(p.title.trim(), specs);
  const gapHandle = slugify(p.handle || p.title);
  const { pairs: mm } = consolidatedPairs(catalogTitle, p.body_html || '', gapHandle);
  let s = 0;
  const t = p.title || '';
  const html = p.body_html || '';
  if (KEY_RE.test(t)) s += 8;
  if (/\b(19|20)\d{2}/.test(t)) s += 10;
  if (/fcc/i.test(t) || /fcc/i.test(html)) s += 8;
  if (/compatible with/i.test(html)) s += 18;
  if (p.images?.[0]?.src) s += 5;
  const price = Number(p.variants?.[0]?.price || 0);
  if (price >= 12 && price <= 450) s += 6;
  if (html.includes('<li')) s += 6;

  const newPairs = countNewPairs(mm, storeMm);
  let newMakes = 0;
  for (const pair of mm) {
    const make = pair.split('|')[0];
    if (!storeMakes.has(make)) newMakes++;
  }
  if (!mm.size) s -= 40;
  s += newPairs * 120;
  s += newMakes * 40;
  if (newPairs === 0) s -= 200;
  return { score: s, catalogTitle, mm, newPairs, newMakes };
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

async function fetchCompetitorProducts(baseUrl, sourceId) {
  const all = [];
  for (let page = 1; page <= 55; page++) {
    const url = `${baseUrl}?limit=250&page=${page}`;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'BKS-Import/1.0' },
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok) break;
      const data = await res.json();
      const batch = data.products || [];
      if (!batch.length) break;
      all.push(...batch);
      if (batch.length < 250) break;
    } catch (e) {
      console.warn(`[fetch-stop] ${sourceId} page ${page}:`, e.message?.slice(0, 60));
      break;
    }
  }
  return all;
}

function loadOurCatalog() {
  const keys = new Set();
  const handles = new Set();
  let cursor = null;
  for (let i = 0; i < 80; i++) {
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
      if (p.handle.startsWith('gap-')) handles.add(p.handle.slice(4));
    }
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return { keys, handles };
}

function extractFitment(catalogTitle, competitorHtml, handle) {
  return parseYmmForGapProduct(catalogTitle, competitorHtml || '', handle);
}

async function createProduct(p, sourceId, locationId) {
  const specs = parseSpecsFromHtml(p.body_html || '');
  const title = buildCatalogTitle(p.title.trim(), specs);
  let handle = slugify(p.handle || p.title);
  const ymmList = cleanFitmentEntries(title, p.body_html || '', handle);
  const desc = buildMainlandDescription(title, specs, ymmList);
  const price = String(p.variants?.[0]?.price || '0.00');
  const sku = deriveSku(p.variants?.[0]?.sku, specs, handle);
  const img = p.images?.[0]?.src;
  const tags = [TAG_MAINLAND, TAG_GAP, handle, `source-${sourceId}`];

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

  shopifyGql(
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

  try {
    await publishProductToOnlineStore(product.id);
  } catch (_) {}

  return {
    ...product,
    descriptionHtml: desc,
    catalogTitle: title,
    competitorHtml: p.body_html || '',
    sourceId,
  };
}

function appendYmmToCsv(createdProducts) {
  const { header, rows } = parseExistingCsv(fs.readFileSync(CSV_PATH, 'utf8'));
  let added = 0;
  const report = [];

  for (const p of createdProducts) {
    const ymmList = cleanFitmentEntries(p.catalogTitle, p.competitorHtml, p.handle);
    if (!ymmList.length) {
      report.push({ handle: p.handle, ymm: [], note: 'no-ymm' });
      continue;
    }
    const fitment = [];
    for (const { make, model, year } of ymmList) {
      if (!ymmIsValidModel(model)) continue;
      const key = rowKey(make, model, year);
      const line = ymmRow(make, model, year, p.handle);
      if (!rows.has(key)) added++;
      rows.set(key, line);
      fitment.push(`${make} ${model} ${year}`);
    }
    report.push({ handle: p.handle, ymm: [...new Set(fitment)].slice(0, 8) });
  }

  fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
  return { added, report, total: rows.size };
}

async function addEasysearchTags(handles) {
  let ok = 0;
  for (const handle of handles) {
    try {
      const data = shopifyGql(`{
        productByHandle(handle: "${handle}") { id handle tags }
      }`);
      const p = data.productByHandle;
      if (!p) continue;
      const tags = (p.tags || []).map((t) => t.trim()).filter(Boolean);
      if (tags.includes(handle)) {
        ok++;
        continue;
      }
      shopifyGql(
        `mutation ($input: ProductInput!) {
          productUpdate(input: $input) { product { handle } userErrors { message } }
        }`,
        { input: { id: p.id, tags: [...tags, handle].join(', ') } }
      );
      ok++;
      await new Promise((r) => setTimeout(r, 400));
    } catch (e) {
      console.warn('[tag-skip]', handle, e.message?.slice(0, 80));
    }
  }
  console.log(`EasySearch tags: ${ok}/${handles.length}`);
}

async function main() {
  console.log('Loading store catalog + YMM index...');
  const storeMm = loadStoreMakeModels();
  const ours = loadOurCatalog();
  console.log(`Store: ${storeMm.pairs.size} make|model pairs, ${ours.handles.size} handles`);

  const seenImport = new Set();
  const candidates = [];

  for (const src of SOURCES) {
    console.log(`Fetching ${src.id}...`);
    const batch = await fetchCompetitorProducts(src.url, src.id);
    console.log(`  ${batch.length} products`);
    if (!batch.length) continue;

    for (const p of batch) {
      if (!isSingleKeyProduct(p)) continue;
      const compHandle = (p.handle || '').trim();
      const gapHandle = slugify(compHandle || p.title);
      if (ours.handles.has(gapHandle) || ours.handles.has(compHandle)) continue;

      const key = normalizeKey(p.title);
      if (!key || key.length < 4) continue;
      if (ours.keys.has(key) || seenImport.has(key)) continue;

      const { score, catalogTitle, mm, newPairs, newMakes } = scoreCandidate(
        p,
        storeMm,
        storeMm.makes
      );
      if (newPairs === 0 || mm.size === 0) continue;
      if (!/fcc/i.test(catalogTitle) && !/fcc/i.test(p.body_html || '')) continue;
      const img = p.images?.[0]?.src;
      if (!img || BAD_IMG.test(img)) continue;

      seenImport.add(key);
      candidates.push({
        ...p,
        _source: src.id,
        _key: key,
        _score: score,
        _catalogTitle: catalogTitle,
        _newPairs: newPairs,
        _newMakes: newMakes,
        _mm: [...mm],
      });
    }
  }

  candidates.sort((a, b) => b._score - a._score);

  const perSource = Object.fromEntries(SOURCES.map((s) => [s.id, []]));
  for (const c of candidates) perSource[c._source].push(c);

  const minPerSource = Math.max(8, Math.floor(LIMIT / 4));
  const batch = [];
  for (const src of SOURCES) {
    batch.push(...(perSource[src.id] || []).slice(0, minPerSource));
  }
  if (batch.length < LIMIT) {
    const picked = new Set(batch.map((p) => p._key));
    const rest = candidates.filter((p) => !picked.has(p._key));
    batch.push(...rest.slice(0, LIMIT - batch.length));
  }
  const seenSlot = new Set();
  const finalBatch = [];
  for (const c of batch) {
    if (finalBatch.length >= LIMIT) break;
    const gapHandle = slugify(c.handle || c.title);
    const { pairs } = consolidatedPairs(c._catalogTitle, c.body_html || '', gapHandle);
    if (countNewPairs(pairs, storeMm) === 0) continue;
    const fcc = (c._catalogTitle.match(/FCC:\s*([A-Z0-9-]+)/i) || [])[1] || '';
    const slot = `${fcc}|${[...pairs].sort().join(';')}`;
    if (fcc && seenSlot.has(slot)) continue;
    seenSlot.add(slot);
    finalBatch.push(c);
  }
  if (finalBatch.length < LIMIT) {
    for (const c of candidates) {
      if (finalBatch.length >= LIMIT) break;
      if (finalBatch.some((x) => x._key === c._key)) continue;
      finalBatch.push(c);
    }
  }

  console.log(`Candidates (new make/model): ${candidates.length}, importing: ${finalBatch.length}`);
  if (!finalBatch.length) {
    console.log('Nothing to import.');
    return;
  }

  if (dryRun) {
    finalBatch.forEach((p, i) =>
      console.log(
        `${i + 1}. [${p._source}] +${p._newPairs}mm ${p._mm.slice(0, 2).join(', ')} | ${p._catalogTitle.slice(0, 90)}`
      )
    );
    return;
  }

  const created = [];
  for (const p of finalBatch) {
    try {
      let handle = slugify(p.handle || p.title);
      if (ours.handles.has(handle)) handle = `${handle}-${p._source.split('-')[0]}`.slice(0, 80);
      const product = await createProduct({ ...p, handle: handle.replace(/^gap-/, '') }, p._source);
      ours.keys.add(p._key);
      ours.handles.add(product.handle);
      for (const pair of p._mm) storeMm.pairs.add(pair);
      created.push(product);
      console.log('[created]', product.handle, `+${p._newPairs} new mm`, '←', p._source);
      await new Promise((r) => setTimeout(r, 500));
    } catch (e) {
      console.error('[skip]', p._catalogTitle.slice(0, 70), e.message);
    }
  }

  console.log(`Created ${created.length}/${finalBatch.length}`);
  if (!created.length) return;

  const { added, report, total } = appendYmmToCsv(created);
  console.log(`YMM CSV: +${added} new keys, ${total} total rows`);

  console.log('Adding EasySearch filter tags...');
  await addEasysearchTags(created.map((p) => p.handle));

  console.log('Pushing CSV to theme', THEME_ID);
  try {
    execSync(
      `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
      { stdio: 'inherit', encoding: 'utf8', timeout: 600000 }
    );
  } catch (e) {
    console.warn('[theme-push-fail]', e.message?.slice(0, 120));
    console.warn('Run: node scripts/bks-push-ymm-csv.mjs');
  }

  const reportPath = path.join(
    __dirname,
    'data',
    process.env.BKS_IMPORT_REPORT ||
      (LIMIT >= 100 ? 'import-150-keys-report.json' : 'import-50-new-keys-report.json')
  );
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(
    reportPath,
    JSON.stringify(
      {
        created: created.map((p) => ({
          handle: p.handle,
          title: p.title,
          source: p.sourceId,
        })),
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
