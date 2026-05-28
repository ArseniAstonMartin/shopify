/**
 * Append mainland products to EasySearch YMM CSV and upload to Shopify Files.
 *
 * Usage: node scripts/bks-easysearch-sync-mainland.mjs
 *        node scripts/bks-easysearch-sync-mainland.mjs --dry-run
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  parseYmmEntries,
  ymmRow,
  rowKey,
  parseExistingCsv,
} from './bks-mainland-ymm.mjs';
import { STORE } from './bks-shopify-rest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');
const CSV_URL =
  'https://cdn.shopify.com/s/files/1/1101/5888/t/2/assets/s1zifj-t0_myshopify_com.csv';
const CSV_FILENAME = 's1zifj-t0_myshopify_com.csv';
const dryRun = process.argv.includes('--dry-run');

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}`;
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

function listMainlandProducts() {
  const all = [];
  let cursor = null;
  for (let i = 0; i < 10; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100, query: "tag:bks-mainland-ship"${after}) {
        pageInfo { hasNextPage endCursor }
        nodes { handle title descriptionHtml }
      }
    }`);
    all.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return all;
}

const localAsset = path.join(__dirname, '..', 'assets', CSV_FILENAME);
console.log('Loading EasySearch CSV base...');
let existingText;
if (fs.existsSync(localAsset)) {
  existingText = fs.readFileSync(localAsset, 'utf8');
  console.log('Using local theme asset as base');
} else {
  existingText = await fetch(CSV_URL).then((r) => r.text());
}
const { header, rows } = parseExistingCsv(existingText);
console.log(`Existing rows: ${rows.size}`);

const products = listMainlandProducts();
console.log(`Mainland products: ${products.length}`);

const newRows = [];
let skippedNoYmm = 0;

for (const p of products) {
  const ymmList = parseYmmEntries(p.title, p.descriptionHtml || '');
  if (!ymmList.length) {
    skippedNoYmm++;
    console.warn('[no-ymm]', p.handle, p.title.slice(0, 60));
    continue;
  }
  for (const { make, model, year } of ymmList) {
    if (/fitment summary/i.test(model)) continue;
    const key = rowKey(make, model, year);
    if (rows.has(key)) continue;
    const line = ymmRow(make, model, year, p.handle);
    newRows.push(line);
    rows.set(key, line);
  }
}

const outPath = path.join(__dirname, 'data', 'easysearch-mainland-append.csv');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, [header, ...newRows].join('\n') + '\n', 'utf8');
console.log(`New YMM rows: ${newRows.length} (skipped ${skippedNoYmm} non-vehicle SKUs)`);
console.log('Wrote', outPath);

if (!newRows.length) {
  console.log('Nothing to add.');
  process.exit(0);
}

const mergedPath = path.join(__dirname, 'data', 'easysearch-merged.csv');
const merged = [header, ...rows.values()].join('\n') + '\n';
fs.writeFileSync(mergedPath, merged, 'utf8');
console.log('Merged CSV:', mergedPath, 'lines', merged.split('\n').length);

if (dryRun) {
  console.log('Dry run — not uploading.');
  newRows.filter((l) => /Stinger|Dodge,Ram,2019/.test(l)).slice(0, 12).forEach((l) => console.log(' ', l));
  process.exit(0);
}

const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const assetPath = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
fs.copyFileSync(mergedPath, assetPath);

console.log('Pushing merged CSV to live theme', THEME_ID, '...');
execSync(
  `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
  { stdio: 'inherit', encoding: 'utf8' }
);

console.log('Theme CSV updated. Storefront override loads this file via bks-easysearch-db-override.js');
console.log('Test: Kia > Stinger > 2019 →', products.find((p) => p.handle.includes('stinger'))?.handle);
