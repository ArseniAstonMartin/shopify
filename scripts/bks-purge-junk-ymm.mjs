/**
 * Remove junk make|model rows from EasySearch CSV only.
 *   node scripts/bks-purge-junk-ymm.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseExistingCsv, parseCsvLine, cleanField } from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const STORE = 's1zifj-t0.myshopify.com';

const JUNK_EXACT = new Set(
  [
    'BMW|MHz',
    'Cadillac|SRX (C1UL)',
    'Ford|B-Max',
    'Ford|Bit',
    'Ford|C-Max',
    'Ford|Kuga',
    'Ford|PEPS',
    'Ford|S-Max',
    'Jaguar|F Type',
    'Kia|Forte EX',
    'Kia|Soul EV',
    'Kia|Soul EV+ (Plus)',
    'Kia|Soul! (Exclaim)',
    'Land Rover|Discover',
    'Land Rover|LR2',
    'Lexus|IS250 CV',
    'Lexus|IS350 CV',
    'Lexus|ISC',
    'Lexus|ISF',
    'Toyota|Yaris iA',
  ].map((s) => s.toLowerCase())
);

function isJunkRow(make, model) {
  const key = `${make}|${model}`.toLowerCase();
  if (JUNK_EXACT.has(key)) return true;
  if (make === 'Mercedes' && /^Mercedes-Benz\b/i.test(model)) return true;
  return false;
}

const { header, rows } = parseExistingCsv(fs.readFileSync(CSV_PATH, 'utf8'));
let removed = 0;

for (const [rk, line] of [...rows.entries()]) {
  const parts = parseCsvLine(line);
  if (parts.length < 4) continue;
  const make = cleanField(parts[0]);
  const model = cleanField(parts[1]);
  if (isJunkRow(make, model)) {
    rows.delete(rk);
    removed++;
  }
}

fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
console.log(`Removed ${removed} junk YMM rows`);

execSync(
  `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
  { stdio: 'inherit', encoding: 'utf8', timeout: 120000 }
);
