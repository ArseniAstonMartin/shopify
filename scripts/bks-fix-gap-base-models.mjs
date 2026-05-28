/**
 * Collapse gap CSV fitment to base Make / Model / Year (no trims).
 *   node scripts/bks-fix-gap-base-models.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  parseExistingCsv,
  parseCsvLine,
  cleanField,
  sanitizeFitmentModel,
  consolidateFitmentEntries,
  ymmRow,
  rowKey,
} from './bks-mainland-ymm.mjs';
import { FITMENT_30 } from './bks-fix-30-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const STORE = 's1zifj-t0.myshopify.com';

function yrs(a, b) {
  const out = [];
  for (let y = a; y <= b; y++) out.push(y);
  return out;
}

const EXTRA_MANUAL = {
  'gap-2012-2019-subaru-4-button-remote-head-key-pn-57497-fj031-cwtwbu766-aftermarket': [
    { make: 'Subaru', model: 'WRX', years: yrs(2012, 2019) },
    { make: 'Subaru', model: 'STI', years: yrs(2012, 2019) },
  ],
  'gap-2018-2020-acura-tlx-ilx-4-button-smart-key-pn-72147-tz3-a32-kr5v2x-driver-2-oem': [
    { make: 'Acura', model: 'ILX', years: yrs(2018, 2020) },
    { make: 'Acura', model: 'TLX', years: yrs(2018, 2020) },
  ],
  'gap-2018-2019-acura-tlx-ilx-4-button-smart-key-pn-72147-tz3-a21-kr5v21-oem-refurb': [
    { make: 'Acura', model: 'ILX', years: yrs(2018, 2019) },
    { make: 'Acura', model: 'TLX', years: yrs(2018, 2019) },
  ],
};

const MANUAL = { ...FITMENT_30, ...EXTRA_MANUAL };

function manualRows(handle) {
  const specs = MANUAL[handle];
  if (!specs) return null;
  const rows = [];
  for (const s of specs) {
    for (const year of s.years) {
      rows.push({ make: s.make, model: s.model, year });
    }
  }
  return rows;
}

const csvText = fs.readFileSync(CSV_PATH, 'utf8');
const rawByHandle = new Map();

for (const line of csvText.split(/\r?\n/)) {
  if (!/>>(gap-[^$]+)/.test(line)) continue;
  const parts = parseCsvLine(line);
  if (parts.length < 4) continue;
  const make = cleanField(parts[0]);
  const model = cleanField(parts[1]);
  const year = Number(cleanField(parts[2]));
  const handle = parts.slice(3).join(',').match(/>>(gap-[^$]+)/)?.[1];
  if (!handle || !make || !model || !year) continue;
  if (!rawByHandle.has(handle)) rawByHandle.set(handle, []);
  rawByHandle.get(handle).push({ make, model, year });
}

const fitmentByHandle = new Map();
for (const [handle, raw] of rawByHandle) {
  const manual = manualRows(handle);
  const rows = manual ?? consolidateFitmentEntries(raw);
  if (rows.length) fitmentByHandle.set(handle, rows);
}

const { header, rows } = parseExistingCsv(csvText);
let removed = 0;
for (const [key, line] of [...rows.entries()]) {
  if (/>>(gap-[^$]+)/.test(line)) {
    rows.delete(key);
    removed++;
  }
}

let added = 0;
for (const [handle, fitment] of fitmentByHandle) {
  for (const r of fitment) {
    rows.set(rowKey(r.make, r.model, r.year), ymmRow(r.make, r.model, r.year, handle));
    added++;
  }
}

fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
console.log(`CSV: removed ${removed} gap rows, added ${added} base-model rows for ${fitmentByHandle.size} handles`);

execSync(
  `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
  { stdio: 'inherit', encoding: 'utf8', timeout: 120000 }
);
