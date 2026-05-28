/**
 * Merge EasySearch CSV rows where the same base model is spelled differently
 * (e.g. BMW "3 Series" vs "3-Series"). Keeps one canonical model name per group,
 * preserves all years and product handles.
 *
 *   node scripts/bks-merge-csv-model-aliases.mjs
 *   node scripts/bks-merge-csv-model-aliases.mjs --apply
 */
import { execSync } from 'child_process';
import fs from 'fs';
import { cleanField, parseCsvLine, ymmRow } from './bks-mainland-ymm.mjs';
import { STORE } from './bks-shopify-rest.mjs';

const APPLY = process.argv.includes('--apply');
const CSV_PATH = 'assets/s1zifj-t0_myshopify_com.csv';
const SNIPPET_PATH = 'snippets/bks-easysearch-db-fix.liquid';
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const CACHE_TAG = '20260528modelmerge';

/** make|normalizedKey -> canonical display model */
const CANONICAL_BY_MAKE_KEY = {
  'BMW|3series': '3-Series',
  'BMW|5series': '5-Series',
  'Mazda|bseries': 'B-Series',
  'Buick|lacrosse': 'LaCrosse',
  'Cadillac|deville': 'DeVille',
  'Saturn|ion': 'Ion',
  'Scion|tc': 'tC',
  'Scion|xd': 'xD',
  'Scion|iq': 'iQ',
};

function modelKey(model) {
  return String(model || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function lookupCanonical(make, model) {
  return CANONICAL_BY_MAKE_KEY[`${make}|${modelKey(model)}`] || model;
}

function extractHandle(tail) {
  const m = String(tail || '').match(/>>(.*?)\$\$\$/);
  return m ? m[1] : '';
}

const text = fs.readFileSync(CSV_PATH, 'utf8');
const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
const header = lines[0];
const out = [header];
const seen = new Set();
const merges = [];

for (const line of lines.slice(1)) {
  const parts = parseCsvLine(line);
  if (parts.length < 4) continue;

  const make = cleanField(parts[0]);
  const model = cleanField(parts[1]);
  const year = cleanField(parts[2]);
  const tail = parts.slice(3).join(',');

  if (!make || !model || !year || /fitment summary/i.test(model)) {
    out.push(line);
    continue;
  }

  const canonical = lookupCanonical(make, model);
  if (canonical !== model) {
    merges.push({ make, from: model, to: canonical, year });
  }

  const handle = extractHandle(tail);
  if (!handle) {
    out.push(line);
    continue;
  }

  const row = ymmRow(make, canonical, year, handle);
  if (seen.has(row)) continue;
  seen.add(row);
  out.push(row);
}

const summary = {};
for (const m of merges) {
  const k = `${m.make}|${m.from} -> ${m.to}`;
  summary[k] = (summary[k] || 0) + 1;
}

const report = {
  applied: APPLY,
  rowsBefore: lines.length - 1,
  rowsAfter: out.length - 1,
  rowsRemovedExactDupes: lines.length - out.length,
  mergeCounts: summary,
};

fs.writeFileSync('scripts/data/csv-model-alias-merge-report.json', JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report, null, 2));

if (!APPLY) {
  console.log('Dry run. Re-run with --apply to write CSV and push theme.');
  process.exit(0);
}

fs.writeFileSync(CSV_PATH, out.join('\n') + '\n', 'utf8');

const snippet = fs.readFileSync(SNIPPET_PATH, 'utf8');
const bumped = snippet.replace(/v=[^'"]+/i, `v=${CACHE_TAG}`);
if (bumped === snippet) {
  throw new Error(`Could not bump cache tag in ${SNIPPET_PATH}`);
}
fs.writeFileSync(SNIPPET_PATH, bumped, 'utf8');

execSync(
  `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --only "snippets/bks-easysearch-db-fix.liquid" --allow-live --nodelete`,
  { stdio: 'inherit', encoding: 'utf8', timeout: 300000 }
);

console.log('CSV merged and theme pushed.');
