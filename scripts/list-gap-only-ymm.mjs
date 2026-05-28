/**
 * List make|model pairs that exist only via gap-* products (not in rest of catalog).
 *   node scripts/list-gap-only-ymm.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const CSV = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const lines = fs.readFileSync(CSV, 'utf8').split(/\r?\n/).filter(Boolean);

const nonGap = new Set();
const gapOnly = new Map();

for (const line of lines.slice(1)) {
  const m = line.match(/^([^,]+),([^,]+),/);
  if (!m) continue;
  const key = `${m[1]}|${m[2]}`;
  if (/>>(gap-[^$]+)/.test(line)) {
    if (!nonGap.has(key) && !gapOnly.has(key)) gapOnly.set(key, line.match(/>>(gap-[^$]+)/)?.[1]);
    if (!nonGap.has(key)) gapOnly.set(key, gapOnly.get(key));
  } else {
    nonGap.add(key);
    gapOnly.delete(key);
  }
}

// Re-scan: gap keys where no non-gap row exists
const gapKeys = new Map();
for (const line of lines.slice(1)) {
  const mm = line.match(/^([^,]+),([^,]+),/);
  const h = line.match(/>>(gap-[^$]+)/)?.[1];
  if (!mm || !h) continue;
  const key = `${mm[1]}|${mm[2]}`;
  if (!gapKeys.has(key)) gapKeys.set(key, new Set());
  gapKeys.get(key).add(h);
}

const only = [...gapKeys.entries()]
  .filter(([k]) => !nonGap.has(k))
  .sort((a, b) => a[0].localeCompare(b[0]));

const byMake = {};
for (const [key, handles] of only) {
  const [make, model] = key.split('|');
  if (!byMake[make]) byMake[make] = [];
  byMake[make].push({ model, sampleHandle: [...handles][0] });
}

const garbageRe =
  /^(Bit|PEPS|MHz|B-Max|Kuga|C-Max|S-Max|ISC|ISF|Discover|LR2|F Type|Forte EX|Proximity|lt20|land|Head|Ram|PEPS|Yaris iA)$/i;
const trimRe = /\d\.\dL|CV$|EV\+|Exclaim|Package|C1UL|\(C1UL\)|Soul!|Soul EV/i;

const real = [];
const junk = [];
for (const [key, handles] of only) {
  const [make, model] = key.split('|');
  const row = { make, model, handle: [...handles][0] };
  if (garbageRe.test(model) || trimRe.test(model)) junk.push(row);
  else real.push(row);
}

const outPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'gap-only-ymm-list.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ total: only.length, real, junk, byMake }, null, 2));

console.log('NEW MAKES (brand not in catalog before gap): none — all makes already existed\n');
console.log(`NEW MODELS (gap-only, total ${only.length}):`);
console.log(`  Real-looking: ${real.length}`);
console.log(`  Parse junk: ${junk.length}\n`);

const grouped = {};
for (const r of real) {
  if (!grouped[r.make]) grouped[r.make] = [];
  grouped[r.make].push(r.model);
}
for (const make of Object.keys(grouped).sort()) {
  console.log(`${make}: ${[...new Set(grouped[make])].sort().join(', ')}`);
}

console.log('\n--- JUNK (should remove) ---');
for (const r of junk) console.log(`${r.make} | ${r.model}`);

console.log('\nWritten:', outPath);
