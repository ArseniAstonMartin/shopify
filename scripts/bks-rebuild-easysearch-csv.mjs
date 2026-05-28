/**
 * Rebuild YMM CSV from legacy EasySearch export + clean mainland rows.
 * Strips CSV quotes, removes bad "Fitment summary" rows.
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
const LEGACY_CSV =
  'https://cdn.shopify.com/s/files/1/1101/5888/t/2/assets/s1zifj-t0_myshopify_com.csv';
const CSV_FILENAME = 's1zifj-t0_myshopify_com.csv';
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';

function shopifyGql(query) {
  const TMP = path.join(__dirname, '.tmp-gql');
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}`;
  const qPath = path.join(TMP, `q-${id}.graphql`);
  fs.writeFileSync(qPath, query.trim());
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" --allow-mutations --json`,
    { encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }
  );
  try {
    fs.unlinkSync(qPath);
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

console.log('Downloading legacy EasySearch CSV...');
const legacyText = await fetch(LEGACY_CSV).then((r) => r.text());
const { header, rows } = parseExistingCsv(legacyText);
console.log(`Legacy rows (cleaned): ${rows.size}`);

const products = listMainlandProducts();
let added = 0;
for (const p of products) {
  const ymmList = parseYmmEntries(p.title, p.descriptionHtml || '');
  for (const { make, model, year } of ymmList) {
    if (/fitment summary/i.test(model)) continue;
    const key = rowKey(make, model, year);
    if (rows.has(key)) continue;
    rows.set(key, ymmRow(make, model, year, p.handle));
    added++;
  }
}

const merged = [header, ...rows.values()].join('\n') + '\n';
const assetPath = path.join(__dirname, '..', 'assets', CSV_FILENAME);
fs.writeFileSync(assetPath, merged, 'utf8');
console.log(`Wrote ${assetPath} (${rows.size} rows, +${added} mainland)`);

const stinger = [...rows.values()].filter((l) => l.startsWith('Kia,Stinger,'));
console.log('Kia Stinger rows:', stinger.length);
stinger.forEach((l) => console.log(' ', l));

execSync(
  `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/${CSV_FILENAME}" --allow-live --nodelete`,
  { stdio: 'inherit', encoding: 'utf8' }
);
