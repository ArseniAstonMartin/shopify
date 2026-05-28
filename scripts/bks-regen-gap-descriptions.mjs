/**
 * Regenerate descriptionHtml for all bks-gap-import / mainland products
 * using CURSOR_SHOPIFY_BULK_PRODUCT_ROLE.md structure.
 *
 *   node scripts/bks-regen-gap-descriptions.mjs --dry-run
 *   node scripts/bks-regen-gap-descriptions.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  parseSpecsFromHtml,
  buildMainlandDescription,
  competitorHandleFromOurs,
  fitmentRowsFromCsv,
} from './bks-mainland-content.mjs';
import { parseYmmForGapProduct } from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE = 's1zifj-t0.myshopify.com';
const TMP = path.join(__dirname, '.tmp-gql');
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');

const SOURCES = [
  { id: 'bestkeysupply', url: 'https://bestkeysupply.com/collections/all/products.json' },
  { id: 'uhs-hardware', url: 'https://uhs-hardware.com/collections/all/products.json' },
  { id: 'myremotekey', url: 'https://myremotekey.com/collections/all/products.json' },
  { id: 'americankeysupply', url: 'https://americankeysupply.com/collections/all/products.json' },
];

function parseArgs(argv) {
  const args = { dryRun: false, limit: 0 };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--dry-run') args.dryRun = true;
    else if (argv[i] === '--limit') args.limit = Number(argv[++i] || 0);
  }
  return args;
}

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `regen-${id}.graphql`);
  const vPath = path.join(TMP, `regen-${id}.json`);
  fs.writeFileSync(qPath, query.trim(), 'utf8');
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const cmd = `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} --allow-mutations --json`;
  const out = execSync(cmd, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  try {
    fs.unlinkSync(qPath);
    if (fs.existsSync(vPath)) fs.unlinkSync(vPath);
  } catch (_) {}
  const payload = JSON.parse(out);
  if (payload.errors?.length) throw new Error(JSON.stringify(payload.errors));
  return payload.data ?? payload;
}

async function fetchSourceMap(url) {
  const map = new Map();
  for (let page = 1; page <= 40; page++) {
    const res = await fetch(`${url}?limit=250&page=${page}`);
    if (!res.ok) break;
    const data = await res.json();
    const batch = data.products || [];
    if (!batch.length) break;
    for (const p of batch) map.set(p.handle, p);
    if (batch.length < 250) break;
  }
  return map;
}

function listGapProducts() {
  const all = [];
  let cursor = null;
  for (let i = 0; i < 10; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100, query: "tag:bks-gap-import"${after}) {
        pageInfo { hasNextPage endCursor }
        nodes { id handle title descriptionHtml }
      }
    }`);
    all.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return all;
}

function mergeFitment(handle, title, _descriptionHtml, csvText) {
  const fromCsv = fitmentRowsFromCsv(csvText, handle);
  if (fromCsv.length) return fromCsv;
  return parseYmmForGapProduct(title, '', handle);
}

const args = parseArgs(process.argv);
const csvText = fs.readFileSync(CSV_PATH, 'utf8');

const competitorMaps = new Map();
for (const src of SOURCES) {
  try {
    const m = await fetchSourceMap(src.url);
    console.log(`[catalog] ${src.id}: ${m.size}`);
    competitorMaps.set(src.id, m);
  } catch (e) {
    console.warn(`[catalog-skip] ${src.id}`, e.message?.slice(0, 80));
  }
}

const products = listGapProducts();
const batch = args.limit > 0 ? products.slice(0, args.limit) : products;
console.log(`Regenerating descriptions for ${batch.length} products...`);

let ok = 0;
for (const p of batch) {
  const compHandle = competitorHandleFromOurs(p.handle);
  let comp = null;
  for (const m of competitorMaps.values()) {
    comp = m.get(compHandle);
    if (comp) break;
  }
  const specs = comp ? parseSpecsFromHtml(comp.body_html || '') : parseSpecsFromHtml(p.descriptionHtml || '');
  const fitment = mergeFitment(p.handle, p.title, p.descriptionHtml, csvText);
  const desc = buildMainlandDescription(p.title, specs, fitment);

  if (args.dryRun) {
    console.log('[dry-run]', p.handle);
    console.log('  fitment:', fitment.length);
    const lis = [...desc.matchAll(/<strong>([^<]+):<\/strong>\s*([^<]+)/g)].map((m) => `${m[1]}: ${m[2].trim()}`);
    console.log('  bullets:', lis.join(' | '));
    ok++;
    continue;
  }

  try {
    const upd = shopifyGql(
      `mutation ProductUpdate($input: ProductInput!) {
        productUpdate(input: $input) {
          product { id handle }
          userErrors { field message }
        }
      }`,
      { input: { id: p.id, descriptionHtml: desc } }
    );
    const errs = upd.productUpdate?.userErrors || [];
    if (errs.length) throw new Error(JSON.stringify(errs));
    console.log('[ok]', p.handle, `fitment:${fitment.length}`);
    ok++;
    await new Promise((r) => setTimeout(r, 350));
  } catch (e) {
    console.warn('[fail]', p.handle, e.message?.slice(0, 120));
  }
}

console.log(`Done: ${ok}/${batch.length} descriptions ${args.dryRun ? 'previewed' : 'updated'}.`);
