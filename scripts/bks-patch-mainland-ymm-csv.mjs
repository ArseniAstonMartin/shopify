/**
 * Patch EasySearch CSV: standard Make / Model / Year for gap-* (mainland) products only.
 * Removes bad auto-parsed model names; overwrites YMM keys for years in each product's range.
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ymmRow, rowKey, parseExistingCsv } from './bks-mainland-ymm.mjs';

function expandYears(raw) {
  const m = String(raw || '').match(/(19|20)\d{2}(?:\s*-\s*((19|20)\d{2}))?/);
  if (!m) return [];
  const start = Number(m[0].slice(0, 4));
  const end = m[2] ? Number(m[2]) : start;
  const out = [];
  for (let y = start; y <= end && y <= start + 25; y++) out.push(y);
  return out;
}
import { STORE } from './bks-shopify-rest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';

const MODEL_STOP =
  /\b(oem|for|smart|key|remote|fcc|transponder|button|aftermarket|pack|hyq|sy5|gq4|oht|mlb|n5f|with|blade|insert|head|wired|wireless|refurbished|new|compatible|chip|holder|abrites|avdi|mercedes|benz|actros|emulator|calibration|odometer|video|motion|filter|cable|connector|cluster|instrument|jumper|diagnostic|pins|round|limited|series)\b/i;

const BAD_MODEL_RE =
  /(HYQ|HU\d|KPU|GQ4|OHT|BKS\d|OEM\d|\d{4}-\d{4}|Head$|Emergency$|Chip$|Jaugar|landrover|abrites|avdi|mercedes|benz|actros|emulator|calibration|video|motion|filter|cable|connector|cluster|instrument|jumper|diagnostic|pins|round)/i;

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

function listMainland() {
  const all = [];
  let cursor = null;
  for (let i = 0; i < 15; i++) {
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
  return all.filter((p) => p.handle.startsWith('gap-'));
}

function detectMakeLocal(text) {
  const MAKES = [
    'Mercedes-Benz', 'Mercedes', 'Land Rover', 'Chevrolet', 'Volkswagen', 'Mitsubishi',
    'Infiniti', 'Porsche', 'Cadillac', 'Toyota', 'Honda', 'Nissan', 'Ford', 'BMW', 'Audi',
    'Lexus', 'Acura', 'Hyundai', 'Kia', 'Jeep', 'Dodge', 'GMC', 'Volvo', 'Subaru', 'Scion',
    'Mazda', 'Jaguar', 'Buick', 'Saturn', 'Chrysler', 'Ram', 'Mini',
  ];
  const low = text.toLowerCase();
  if (/\bgm\b/.test(low) && /saturn|vue/.test(low)) return 'Saturn';
  if (/\bbmw\b/.test(low) && /\bhu58\b/.test(low)) return 'BMW';
  for (const make of [...MAKES].sort((a, b) => b.length - a.length)) {
    if (low.includes(make.toLowerCase())) return make === 'Mercedes-Benz' ? 'Mercedes' : make;
  }
  return null;
}

function normalizeModelLocal(model, make) {
  let m = model.trim().replace(/\s+/g, ' ');
  if (make === 'Dodge' && /^ram\b/i.test(m)) return 'Ram';
  return m;
}

function modelFromText(rest, make) {
  const low = rest.toLowerCase();
  if (/transit\s*connect/.test(low)) return 'Transit Connect';
  if (/mazda\s*6|mazda6/.test(low)) return 'Mazda6';
  if (/saturn\s*vue/.test(low)) return 'Vue';
  if (/range\s*rover/.test(low)) return 'Range Rover';
  if (/f-150|f150/.test(low)) return 'F-150';
  if (/\bstinger\b/.test(low)) return 'Stinger';
  if (/\bencore\b/.test(low)) return 'Encore';
  if (/\benclave\b/.test(low)) return 'Enclave';
  if (/\bram\b/.test(low) && (make === 'Dodge' || make === 'Ram')) return 'Ram';
  if (/\b86\b/.test(low) && make === 'Toyota') return '86';
  if (make === 'BMW' && /\bhu58\b/.test(low)) return '3-Series';
  if (make === 'Ford' && /\bhu101\b/.test(low)) return 'F-150';
  if (make === 'Mazda' && /mazda\s*6|mazda6/.test(low)) return 'Mazda6';
  if (make === 'Saturn' && /\bvue\b/.test(low)) return 'Vue';
  if (make === 'Mazda' && /^6\b|mazda\s*6/.test(low)) return 'Mazda6';
  if (make === 'Jaguar' && /\b(xf|xj|xk)\b/.test(low)) return 'XF';
  if (make === 'Buick' && /\b(enclave|encore)\b/.test(low)) {
    return /\benclave\b/.test(low) ? 'Enclave' : 'Encore';
  }

  const parts = [];
  for (const w of rest.split(/\s+/)) {
    if (!w || w.length < 2) continue;
    if (MODEL_STOP.test(w)) break;
    if (/^[A-Z0-9]{4,}$/i.test(w) && /\d/.test(w)) break;
    if (/^\d+$/.test(w)) continue;
    parts.push(w);
    if (parts.length >= 3) break;
  }
  let model = normalizeModelLocal(parts.join(' '), make);
  if (!model || BAD_MODEL_RE.test(model) || model.length > 24) return null;
  return model;
}

function parseMainlandFitment(title, descriptionHtml, handle) {
  const entries = [];
  const blob = `${title} ${handle}`.toLowerCase();
  if (/saturn/.test(blob) && /vue/.test(blob)) {
    const years = expandYears(title) || expandYears(handle);
    if (years.length) entries.push({ make: 'Saturn', model: 'Vue', years });
  }
  const years = expandYears(title);
  const make = detectMakeLocal(title);
  if (make && years.length) {
    let rest = title.replace(/^(?:\d+\s*pack\s*-?\s*)?/i, '');
    rest = rest.replace(/^(19|20)\d{2}(?:\s*-\s*(19|20)\d{2})?\s+/i, '');
    rest = rest.replace(new RegExp(`\\b${make}\\b`, 'i'), ' ').trim();
    let model = modelFromText(rest, make);
    if (!model && make === 'BMW' && /\bhu58\b/i.test(title)) model = '3-Series';
    if (!model && make === 'Mazda' && /\bmazda\s*6\b/i.test(title)) model = 'Mazda6';
    if (!model && make === 'Saturn' && /\bvue\b/i.test(title)) model = 'Vue';
    if (!model && make === 'Jaguar' && /\b(xf|xj|xk)\b/i.test(title)) model = 'XF';
    if (model) entries.push({ make, model, years });
  }

  const dedup = new Map();
  for (const e of entries) {
    for (const year of e.years) {
      const k = rowKey(e.make, e.model, year);
      if (!dedup.has(k)) dedup.set(k, { make: e.make, model: e.model, year });
    }
  }
  return [...dedup.values()];
}

function linkHandle(line) {
  const m = line.match(/>>(gap-[^$]+)/);
  return m ? m[1] : null;
}

const { header, rows } = parseExistingCsv(fs.readFileSync(CSV_PATH, 'utf8'));
let removed = 0;

for (const [key, line] of [...rows.entries()]) {
  const parts = line.split(',');
  if (parts.length < 4) continue;
  const model = parts[1].replace(/^"|"$/g, '');
  const h = linkHandle(line);
  if (h && h.startsWith('gap-') && (BAD_MODEL_RE.test(model) || model.length > 22)) {
    rows.delete(key);
    removed++;
  }
}

const products = listMainland();
console.log(`Mainland gap products: ${products.length}, removed bad rows: ${removed}`);

let patched = 0;
for (const p of products) {
  const fitment = parseMainlandFitment(p.title, p.descriptionHtml || '', p.handle);
  if (!fitment.length) {
    console.warn('[no-fitment]', p.handle, p.title.slice(0, 70));
    continue;
  }
  for (const { make, model, year } of fitment) {
    const key = rowKey(make, model, year);
    rows.set(key, ymmRow(make, model, year, p.handle));
    patched++;
  }
  console.log(
    p.handle,
    '→',
    [...new Set(fitment.map((f) => `${f.make} ${f.model} ${f.year}`))].slice(0, 3).join('; ')
  );
}

const out = [header, ...rows.values()].join('\n') + '\n';
fs.writeFileSync(CSV_PATH, out, 'utf8');
console.log(`Wrote ${CSV_PATH} (${rows.size} rows, ${patched} mainland YMM keys set)`);

console.log('Pushing CSV to theme', THEME_ID, '...');
execSync(
  `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
  { stdio: 'inherit', encoding: 'utf8' }
);

console.log('Done. Bump cache: v=20260530ymm4 in snippets/bks-easysearch-db-fix.liquid');
