/**
 * Normalize only the current 150-key batch to real base models:
 * - CSV EasySearch rows: make + base model + year only
 * - product description tables: same normalized fitment table
 *
 * Dry run:
 *   node scripts/bks-fix-150-base-models.mjs
 * Apply:
 *   node scripts/bks-fix-150-base-models.mjs --apply
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { buildMainlandDescription, parseBulletsFromHtml } from './bks-mainland-content.mjs';
import { cleanField, parseCsvLine, ymmRow } from './bks-mainland-ymm.mjs';
import { STORE } from './bks-shopify-rest.mjs';

const APPLY = process.argv.includes('--apply');
const CSV_PATH = 'assets/s1zifj-t0_myshopify_com.csv';
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const TMP = 'scripts/.tmp-gql';

const REPORTS = [
  'scripts/data/import-150-recovered-report.json',
  'scripts/data/import-150-continue-report.json',
  'scripts/data/import-150-replacements-report.json',
  'scripts/data/import-150-final-clarity-report.json',
  'scripts/data/import-150-two-final-replacements-report.json',
];

const MAKES = [
  'Land Rover',
  'Alfa Romeo',
  'Mercedes',
  'Chevrolet',
  'Volkswagen',
  'Mitsubishi',
  'Infiniti',
  'Porsche',
  'Cadillac',
  'Chrysler',
  'Genesis',
  'Toyota',
  'Honda',
  'Nissan',
  'Subaru',
  'Jaguar',
  'Acura',
  'Hyundai',
  'Lexus',
  'Mazda',
  'Dodge',
  'Saturn',
  'Scion',
  'Volvo',
  'Audi',
  'Ford',
  'Jeep',
  'Buick',
  'Kia',
  'GMC',
  'BMW',
  'Ram',
].sort((a, b) => b.length - a.length);

const DELETED = new Set([
  'gap-1999-2005-chrysler-dodge-jeep-keyless-entry-remote-shell-for-gq43vt13t-gq43vt17t',
  'gap-2010-2020-gmagic-4-button-universal-flip-key-instantly-reusable',
  'gap-10-x-2015-2019-ford-3-button-flip-key-pn-164-r8130-n5f-a08taa-oem-recase',
  'gap-10-x-1997-2005-volvo-4-button-keyless-remote-pn-9166200-hyq1512j-oem-recase',
  'gap-10-x-1998-2004-toyota-avalon-4-button-keyless-entry-remote-pn-89742-ac050-hyq12b',
  'gap-10-x-2002-2006-acura-rsx-3-button-keyless-entry-remote-72147-s6m-a02-oucg8d-355h',
  'gap-10-x-2008-2012-audi-4-button-smart-key-pn-8t0959754a-iyzfbsb802-oem-recase',
  'gap-10-x-2008-2013-jeep-4-button-fobik-pn-68066848ae-iyz-c01c-oem-recase',
  'gap-10-x-2012-2020-mazda-cx-3-cx-5-3-button-smart-key-pn-kdy3-67-5dy-wazske13d02-oem',
  'gap-chevrolet-aveo-3button-shell-vqqrk960nat-bkss273',
  'gap-2019-2021-genesis-g70-g90-4-button-smart-key-pn-95440-g9000-tq8-fob-4f16-oem-1',
  'gap-10-x-2016-2022-honda-hr-v-fit-4-button-smart-key-pn-72147-t7s-a01-kr5v1x-oem-rec',
  'gap-2005-2014-toyota-3-button-remote-head-key-silicone-cover-tr47-hyq12bby-aftermark',
]);

const VALID = {
  Acura: ['CL', 'ILX', 'Integra', 'MDX', 'NSX', 'RDX', 'RL', 'RLX', 'RSX', 'TL', 'TLX', 'TSX', 'ZDX'],
  Audi: ['A3', 'A4', 'A5', 'A8', 'Q2L', 'Q3', 'Q5', 'S4'],
  BMW: ['1 Series', '2 Series', '3 Series', '4 Series', '5 Series', '6 Series', '7 Series', 'M3', 'M5', 'M6', 'X1', 'X3', 'X4', 'X5', 'X6', 'i3', 'i8'],
  Cadillac: ['ATS', 'CTS', 'DeVille', 'Escalade', 'SRX', 'XLR'],
  Chevrolet: ['Camaro', 'Cruze', 'Express', 'Monte Carlo', 'Sonic'],
  Chrysler: ['Town & Country'],
  Dodge: ['Grand Caravan'],
  Ford: ['C-Max', 'Crown Victoria', 'E-150', 'E-250', 'E-350', 'Edge', 'F-150', 'F-250', 'F-350', 'F-450', 'F-550', 'F-600', 'F-650', 'F-750', 'Five Hundred', 'Flex', 'Focus', 'GT', 'Ranger', 'Transit Connect'],
  GMC: ['Savana', 'Sierra', 'Yukon'],
  Genesis: ['G70', 'G80', 'G90', 'GV60', 'GV70', 'GV80'],
  Honda: ['Accord', 'Civic', 'Clarity', 'CR-V', 'Fit', 'HR-V'],
  Hyundai: ['Ioniq', 'Kona', 'Nexo'],
  Infiniti: ['EX35', 'EX37', 'FX35', 'FX50', 'G25', 'G35', 'G37', 'JX', 'JX35', 'Q60', 'QX30', 'QX50', 'QX60', 'QX80'],
  Jaguar: ['F-Pace', 'F-Type', 'S-Type', 'Super V8', 'Vanden Plas', 'X-Type', 'XE', 'XF', 'XJ', 'XK'],
  Jeep: ['Commander', 'Compass', 'Grand Cherokee', 'Patriot'],
  Kia: ['EV6', 'EV9', 'K4', 'K5', 'K900', 'Niro', 'Rio', 'Seltos', 'Soul'],
  'Land Rover': ['Discovery', 'LR2', 'LR4', 'Range Rover'],
  Lexus: ['IS', 'IS C', 'IS F', 'IS250', 'IS350', 'LX', 'NX', 'RC F', 'RX', 'UX'],
  Mazda: ['B-Series', 'CX-30', 'CX-50', 'MPV', 'MX-5 Miata', 'Mazda3', 'Mazda6', 'RX-8'],
  Mercedes: ['300 Series', 'A-Class', 'C-Class', 'CL', 'CLA-Class', 'CLK', 'CLS-Class', 'E-Class', 'G-Class', 'GL-Class', 'GLA', 'GLK', 'M-Class', 'ML', 'R-Class', 'S-Class', 'SL', 'SLK', 'SLK-Class', 'SLS'],
  Mitsubishi: ['i-MiEV', 'Outlander'],
  Nissan: ['370Z', 'GT-R'],
  Porsche: ['911', 'Boxster'],
  Ram: ['1500', '2500', '3500', '4500', '5500', 'ProMaster'],
  Saturn: ['ION', 'S-Series', 'SC1', 'SC2', 'SL', 'SL1', 'SL2', 'SW1', 'SW2', 'Vue'],
  Scion: ['Corolla iM', 'FR-S', 'iA', 'iM', 'iQ', 'tC', 'xD'],
  Subaru: ['Impreza', 'STI', 'WRX', 'XV Crosstrek'],
  Toyota: ['4Runner', 'Camry', 'Corolla', 'GR86', 'Prius C', 'Prius V', 'RAV4', 'Yaris'],
  Volkswagen: ['e-Golf', 'Golf', 'GTI'],
  Volvo: ['C30', 'C70', 'S40', 'S60', 'S70', 'S80', 'V40', 'V50', 'V70', 'XC60', 'XC70'],
};

const MANUAL_FITMENT = {
  'gap-kia-seltos-4button-smartkey-nyosyec5fob1907-oem1757': [
    ...range(2019, 2023).map((year) => ({ make: 'Kia', model: 'Seltos', year })),
  ],
  'gap-2004-2011-bmw-3-5-series-3-button-smart-key-pn-6986583-04-kr55wk49127-cas3-315-m': [
    ...range(2004, 2011).map((year) => ({ make: 'BMW', model: '3 Series', year })),
    ...range(2004, 2011).map((year) => ({ make: 'BMW', model: '5 Series', year })),
  ],
};

function range(start, end) {
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

function loadHandles() {
  const handles = new Set();
  for (const file of REPORTS) {
    if (!fs.existsSync(file)) continue;
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const p of json.created || json.recovered || []) {
      if (p.handle && !DELETED.has(p.handle)) handles.add(p.handle);
    }
  }
  return handles;
}

function* reportObjects(value) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) yield* reportObjects(item);
    return;
  }
  yield value;
  for (const v of Object.values(value)) yield* reportObjects(v);
}

function parseReportYmm(line) {
  const text = String(line || '').trim();
  const year = Number(text.match(/\b((?:19|20)\d{2})$/)?.[1]);
  if (!year) return null;
  const withoutYear = text.replace(/\s+(?:19|20)\d{2}$/, '').trim();
  const make = MAKES.find((mk) => withoutYear.toLowerCase().startsWith(`${mk.toLowerCase()} `));
  if (!make) return null;
  return { make, model: withoutYear.slice(make.length).trim(), year };
}

function loadReportFitment(handles) {
  const byHandle = new Map();
  for (const file of REPORTS) {
    if (!fs.existsSync(file)) continue;
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const obj of reportObjects(json)) {
      if (!obj.handle || !handles.has(obj.handle) || !Array.isArray(obj.ymm)) continue;
      for (const entry of obj.ymm) {
        const parsed = parseReportYmm(entry);
        if (!parsed) continue;
        const n = normalized(parsed.make, parsed.model, parsed.year, obj.handle);
        if (!n) continue;
        if (!byHandle.has(obj.handle)) byHandle.set(obj.handle, new Map());
        byHandle.get(obj.handle).set(`${n.make}|${n.model}|${n.year}`, n);
      }
    }
  }
  return byHandle;
}

function handleOf(parts) {
  return String(parts.slice(3).join(',')).match(/>>(.*?)\$\$\$/)?.[1] || '';
}

function titleCase(s) {
  return s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function valid(make, model) {
  return (VALID[make] || []).includes(model);
}

function normalized(make, model, year, handle) {
  let mk = make === 'Landrover' ? 'Land Rover' : make;
  let m = String(model || '')
    .replace(/&amp;/gi, '&')
    .replace(/\b(?:19|20)\d\s*\d\b/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\([^)]*$/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b5\s*Door\s+Base\s+Model\b/gi, ' ')
    .replace(/\bAll\s+Trims\b/gi, ' ')
    .replace(/\b(?:Base|Tech|Technology|Touring|Premium|Limited|Platinum|Sport|STX|Cabriolet|Avant)\b/gi, ' ')
    .replace(/\s+-\s+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  m = m.replace(new RegExp(`^${mk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+`, 'i'), '').trim();
  for (const anyMake of Object.keys(VALID)) {
    m = m.replace(new RegExp(`^${anyMake.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+`, 'i'), '').trim();
  }

  const lower = m.toLowerCase();
  if (year < 1980 || year > 2035) return null;
  if (/^(v2t|nyosy|kfob|nhvwb|fbs4|4btn|vw)\b/i.test(m)) return null;
  if (/silicone|cover|shell|universal|fobik|remote|button|smart|key|fcc|pn/i.test(m)) return null;

  if (mk === 'Acura') {
    if (/tlx/i.test(m)) m = 'TLX';
    else if (/^ilx/i.test(m)) m = 'ILX';
    else if (/^rlx/i.test(m)) m = 'RLX';
    else if (/^rsx/i.test(m)) m = 'RSX';
    else if (/^tsx/i.test(m)) m = 'TSX';
    else if (/^zdx/i.test(m)) m = 'ZDX';
    else if (/^cl$/i.test(m)) m = 'CL';
    else if (/^rl$/i.test(m)) m = 'RL';
    else if (/^tl$/i.test(m)) m = 'TL';
  }
  if (mk === 'Audi') {
    if (/^a3/i.test(m)) m = 'A3';
    else if (/^a4/i.test(m)) m = 'A4';
    else if (/^a5/i.test(m)) m = 'A5';
    else if (/^a8/i.test(m)) m = 'A8';
    else if (/^q2l/i.test(m)) m = 'Q2L';
    else if (/^q3/i.test(m)) m = 'Q3';
    else if (/^q5/i.test(m)) m = 'Q5';
    else if (/^s4/i.test(m)) m = 'S4';
  }
  if (mk === 'BMW') {
    m = m.replace(/^CAS\s+/i, '').replace(/^BMW\s+/i, '').replace(/\s+Series$/i, '');
    if (/^[1-7]\s*Series/i.test(m)) m = `${m.match(/[1-7]/)[0]} Series`;
    else if (/^M3/i.test(m)) m = 'M3';
    else if (/^M5/i.test(m)) m = 'M5';
    else if (/^M6/i.test(m)) m = 'M6';
    else if (/^X[1-6]/i.test(m)) m = m.match(/^X[1-6]/i)[0].toUpperCase();
    else if (/^i3$/i.test(m)) m = 'i3';
    else if (/^i8$/i.test(m)) m = 'i8';
  }
  if (mk === 'Cadillac' && /^xlr$/i.test(m)) m = 'XLR';
  if (mk === 'Chevrolet') {
    if (/^express/i.test(m)) m = 'Express';
    else if (/^monte\s+carlo/i.test(m)) m = 'Monte Carlo';
    else if (/^camaro/i.test(m)) m = 'Camaro';
    else if (/^cruze/i.test(m)) m = 'Cruze';
    else if (/^sonic/i.test(m)) m = 'Sonic';
  }
  if (mk === 'Chrysler' && /town/i.test(m)) m = 'Town & Country';
  if (mk === 'Dodge') {
    if (/^grand\s+caravan/i.test(m)) m = 'Grand Caravan';
    else if (/^pickup\s+(3500|4500|5500)/i.test(m)) {
      mk = 'Ram';
      m = m.match(/(3500|4500|5500)/)[1];
    }
  }
  if (mk === 'Ford') {
    m = m.replace(/^E-Series\s+/i, '').replace(/^F(\d{3})$/i, 'F-$1').replace(/^E(\d{3})$/i, 'E-$1');
    if (/^ranger/i.test(m)) m = 'Ranger';
    if (/^f-\d{3}$/i.test(m)) m = m.toUpperCase();
    if (/^e-\d{3}$/i.test(m)) m = m.toUpperCase();
  }
  if (mk === 'GMC') {
    if (/^savana/i.test(m)) m = 'Savana';
    else if (/^sierra/i.test(m)) m = 'Sierra';
    else if (/^yukon/i.test(m)) m = 'Yukon';
  }
  if (mk === 'Genesis') m = m.toUpperCase();
  if (mk === 'Honda') {
    if (/^cr$/i.test(m) || /^cr-v/i.test(m)) m = 'CR-V';
    else if (/^hr-v/i.test(m)) m = 'HR-V';
    else if (/^accord/i.test(m)) m = 'Accord';
    else if (/^civic/i.test(m)) m = 'Civic';
    else if (/^fit/i.test(m)) m = 'Fit';
  }
  if (mk === 'Hyundai' && /^ae$/i.test(m)) m = 'Ioniq';
  if (mk === 'Infiniti') {
    m = m.replace(/^2103\s+/i, '').replace(/^Infiniti\s+/i, '');
    if (/^jx35/i.test(m)) m = 'JX35';
    else if (/^(ex|fx|g|qx|q)\d+/i.test(m)) m = m.toUpperCase();
  }
  if (mk === 'Jaguar') {
    m = m.replace(/^Jaguar\s+/i, '');
    if (/^xj8$/i.test(m) || /^xkr$/i.test(m)) m = /^xj/i.test(m) ? 'XJ' : 'XK';
    else if (/^s\s*type$/i.test(m)) m = 'S-Type';
    else if (/^x\s*type$/i.test(m)) m = 'X-Type';
    else if (/^f-?pace$/i.test(m)) m = 'F-Pace';
    else if (/^f-?type$/i.test(m)) m = 'F-Type';
    else if (/^(xe|xf|xj|xk)$/i.test(m)) m = m.toUpperCase();
  }
  if (mk === 'Jeep') m = m.replace(/^Jeep\s+/i, '');
  if (mk === 'Kia') {
    if (/^(ev6|ev9|k4|k5|k900)$/i.test(m)) m = m.toUpperCase();
    else m = titleCase(m);
  }
  if (mk === 'Land Rover') m = m.replace(/^Land Rover\s+/i, '');
  if (mk === 'Lexus') {
    if (/^is$/i.test(m)) m = 'IS';
    else if (/^isf$/i.test(m)) m = 'IS F';
    else if (/^rcf$/i.test(m)) m = 'RC F';
    else if (/^(lx|nx|rx|ux)$/i.test(m)) m = m.toUpperCase();
  }
  if (mk === 'Mazda') {
    if (/^b-series/i.test(m)) m = 'B-Series';
    else if (/^rx-?8/i.test(m)) m = 'RX-8';
    else if (/^speed\s*3/i.test(m)) m = 'Mazda3';
    else if (/^cx$/i.test(m) && /cx-30/i.test(handle)) m = 'CX-30';
    else if (/^mx$/i.test(m) || /^mx-5/i.test(m)) m = 'MX-5 Miata';
    else if (/^mpv$/i.test(m)) m = 'MPV';
    else if (/^mazda\s*6$/i.test(m) || /^6$/i.test(m)) m = 'Mazda6';
  }
  if (mk === 'Mercedes') {
    if (/^cla$/i.test(m)) m = 'CLA-Class';
    else if (/^cls$/i.test(m)) m = 'CLS-Class';
    else if (/^glk$/i.test(m)) m = 'GLK';
    else if (/^ml-w/i.test(m) || /^ml$/i.test(m)) m = 'ML';
    else if (/^s-w/i.test(m)) m = 'S-Class';
    else if (/^sl\s*w/i.test(m) || /^sl$/i.test(m)) m = 'SL';
    else if (/^r-w/i.test(m)) m = 'R-Class';
    else if (/^gl-w/i.test(m)) m = 'GL-Class';
    else if (/^g-class/i.test(m)) m = 'G-Class';
    else if (/^m-class/i.test(m)) m = 'M-Class';
    else if (/^r-class/i.test(m)) m = 'R-Class';
    else if (/^sl\s*series/i.test(m)) m = 'SLK-Class';
  }
  if (mk === 'Mitsubishi' && /^i-meiv$/i.test(m)) m = 'i-MiEV';
  if (mk === 'Nissan' && /^gt$/i.test(m)) m = 'GT-R';
  if (mk === 'Ram' && /^promaster/i.test(m)) m = 'ProMaster';
  if (mk === 'Saturn' && /^(ion)$/i.test(m)) m = 'ION';
  if (mk === 'Scion' && /^(ia|im)$/i.test(m)) m = m[0].toLowerCase() + m[1].toUpperCase();
  if (mk === 'Subaru') m = m.replace(/^Subaru\s+/i, '');
  if (mk === 'Toyota') {
    m = m.replace(/^Toyota\s+/i, '');
    if (/^(4-runner|4runner)$/i.test(m)) m = '4Runner';
    else if (/^rav$/i.test(m) || /^rav\s*4$/i.test(m)) m = 'RAV4';
  }
  if (mk === 'Volvo') {
    if (/^vc60$/i.test(m)) m = 'XC60';
    else if (/^vc70$/i.test(m)) m = 'XC70';
    else if (/^(c30|c70|s40|s60|s70|s80|v40|v50|v70|xc60|xc70)$/i.test(m)) m = m.toUpperCase();
  }

  if (!valid(mk, m)) return null;
  return { make: mk, model: m, year };
}

function shopifyGql(query, variables, allowMutations = false) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `fix150-${id}.graphql`);
  const vPath = path.join(TMP, `fix150-${id}.json`);
  fs.writeFileSync(qPath, query.trim(), 'utf8');
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const mut = allowMutations ? '--allow-mutations' : '';
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} ${mut} --json`,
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

function specsFromDesc(html) {
  return Object.fromEntries(parseBulletsFromHtml(html || '').map((b) => [b.label, b.value]));
}

const handles = loadHandles();
const lines = fs.readFileSync(CSV_PATH, 'utf8').split(/\r?\n/).filter(Boolean);
const kept = [];
const byHandle = new Map();
let removedRows = 0;
let normalizedRows = 0;
const examples = [];

for (const line of lines) {
  const parts = parseCsvLine(line);
  if (parts.length < 4) {
    kept.push(line);
    continue;
  }
  const handle = handleOf(parts);
  if (!handles.has(handle)) {
    kept.push(line);
    continue;
  }
  removedRows++;
  const make = cleanField(parts[0]);
  const model = cleanField(parts[1]);
  const year = Number(cleanField(parts[2]));
  const n = normalized(make, model, year, handle);
  if (!n) continue;
  normalizedRows++;
  if (!byHandle.has(handle)) byHandle.set(handle, new Map());
  byHandle.get(handle).set(`${n.make}|${n.model}|${n.year}`, n);
  if ((make !== n.make || model !== n.model) && examples.length < 80) {
    examples.push(`${make} / ${model} / ${year} -> ${n.make} / ${n.model} / ${n.year}`);
  }
}

const reportFitment = loadReportFitment(handles);
for (const [handle, rows] of reportFitment) {
  if (!byHandle.has(handle)) byHandle.set(handle, new Map());
  for (const [key, row] of rows) byHandle.get(handle).set(key, row);
}
for (const [handle, rows] of Object.entries(MANUAL_FITMENT)) {
  if (!handles.has(handle)) continue;
  if (!byHandle.has(handle)) byHandle.set(handle, new Map());
  for (const row of rows) byHandle.get(handle).set(`${row.make}|${row.model}|${row.year}`, row);
}

const appended = [];
for (const [handle, rows] of byHandle) {
  for (const r of [...rows.values()].sort((a, b) => a.make.localeCompare(b.make) || a.model.localeCompare(b.model) || a.year - b.year)) {
    appended.push(ymmRow(r.make, r.model, r.year, handle));
  }
}

const report = {
  dryRun: !APPLY,
  handles: handles.size,
  handlesWithFitment: byHandle.size,
  removedRows,
  normalizedRows,
  appendedRows: appended.length,
  examples,
  noFitmentHandles: [...handles].filter((h) => !byHandle.has(h)),
};

if (!APPLY) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

fs.writeFileSync(CSV_PATH, [...kept, ...appended].join('\n') + '\n', 'utf8');

let updatedProducts = 0;
for (const handle of handles) {
  const map = byHandle.get(handle) || new Map();
  const data = shopifyGql(
    `query ($handle: String!) {
      productByHandle(handle: $handle) { id handle title descriptionHtml }
    }`,
    { handle }
  );
  const p = data.productByHandle;
  if (!p) continue;
  const fitment = [...map.values()];
  const desc = buildMainlandDescription(p.title, specsFromDesc(p.descriptionHtml || ''), fitment);
  const upd = shopifyGql(
    `mutation ($input: ProductInput!) {
      productUpdate(input: $input) { product { handle } userErrors { message field } }
    }`,
    { input: { id: p.id, descriptionHtml: desc } },
    true
  );
  const errs = upd.productUpdate?.userErrors || [];
  if (errs.length) throw new Error(`${handle}: ${JSON.stringify(errs)}`);
  updatedProducts++;
}

execSync(
  `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --only "snippets/bks-easysearch-db-fix.liquid" --allow-live --nodelete`,
  { stdio: 'inherit', encoding: 'utf8', timeout: 300000 }
);

report.updatedProducts = updatedProducts;
fs.writeFileSync('scripts/data/import-150-base-model-fix-report.json', JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report, null, 2));
