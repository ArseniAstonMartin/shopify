/**
 * Product copy for BestKeyShop catalog (bulk role: CURSOR_SHOPIFY_BULK_PRODUCT_ROLE.md).
 */
import {
  parseCsvLine,
  cleanField,
  sanitizeFitmentModel,
  consolidateFitmentEntries,
} from './bks-mainland-ymm.mjs';

const TITLE_MAKES = [
  'Mercedes-Benz',
  'Mercedes',
  'Land Rover',
  'Chevrolet',
  'Volkswagen',
  'Mitsubishi',
  'Infiniti',
  'Porsche',
  'Cadillac',
  'Toyota',
  'Honda',
  'Nissan',
  'Ford',
  'BMW',
  'Audi',
  'Lexus',
  'Acura',
  'Hyundai',
  'Kia',
  'Jeep',
  'Dodge',
  'GMC',
  'Volvo',
  'Subaru',
  'Scion',
  'Mazda',
  'Jaguar',
  'Buick',
  'Saturn',
  'Chrysler',
  'Ram',
  'Lincoln',
  'Mini',
];

export function stripHtml(html) {
  return (html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\b(best\s*key\s*supply|uhs\s*hardware|myremotekey|american\s*key\s*supply)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SKIP_BULLET_LABELS =
  /^key\s*type$|^sku$|^compatibility$|^compatible\s+with|^note$|^description$|^title$|^manufacturer$|^model$|^condition$|^make$|^year\s*range$/i;

function isKnownMake(name) {
  const n = String(name || '').trim().toLowerCase();
  if (TITLE_MAKES.some((mk) => mk.toLowerCase() === n)) return true;
  return /^(alfa romeo|genesis|rivian|polestar|mitsubishi|mercedes|land rover|jeep|gmc)$/i.test(n);
}

function looksLikeFitmentBullet(label, value) {
  const v = String(value || '').trim();
  if (/^make$/i.test(label) || /model.*year\s*range/i.test(v)) return true;
  if (isKnownMake(label) && /\//.test(v) && /(19|20)\d{2}/.test(v)) return true;
  if (isKnownMake(label) && v && !/^(yes|no|oem|aftermarket)$/i.test(v)) return true;
  return false;
}

/** Skip fitment table header/body rows mistaken for spec bullets. */
function isFitmentTableRow(cells) {
  if (!cells.length) return false;
  const a = cells[0].trim();
  const b = (cells[1] || '').trim();
  const c = (cells[2] || '').trim();
  if (/^make$/i.test(a) && (/^model$/i.test(b) || /model.*year\s*range/i.test(b))) return true;
  if (/^year\s*range$/i.test(c) || /^year\s*range$/i.test(b)) return true;
  if (cells.length >= 3 && isKnownMake(a) && b && /(19|20)\d{2}/.test(c)) return true;
  if (isKnownMake(a) && /model.*year/i.test(cells.slice(1).join(' '))) return true;
  return false;
}

const BULLET_LABEL_ORDER = [
  'FCC ID',
  'IC',
  'PN',
  'Replaces PN',
  'Board No.',
  'Frequency',
  'Chip',
  'Transponder',
  'Buttons',
  'Battery',
  'Emergency Key',
  'Test Key',
  'Programming',
  'Original OEM',
  'Aftermarket',
];

function normalizeBulletLabel(label) {
  const l = String(label || '').replace(/:$/, '').trim();
  if (/^fcc\b/i.test(l)) return 'FCC ID';
  if (/^part\s*numbers?$/i.test(l) || /^pn$/i.test(l)) return 'PN';
  if (/^replaces\s*pn$/i.test(l)) return 'Replaces PN';
  if (/^aftermarket\s+emergency\s+key/i.test(l)) return 'Emergency Key';
  if (/^emergency\s+(key|blade)/i.test(l)) return 'Emergency Key';
  if (/^board\s*no/i.test(l)) return 'Board No.';
  return l;
}

/** Parse supplier <li> spec lines (UHS / BKS style). */
export function parseBulletsFromHtml(html) {
  const bullets = [];
  const seen = new Set();

  for (const item of (html || '').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
    let inner = item[1].replace(/<a[^>]*>([\s\S]*?)<\/a>/gi, '$1');
    const text = stripHtml(inner).replace(/\s+/g, ' ').trim();
    if (!text || /compatible with the following/i.test(text)) continue;

    if (/^original\s+oem$/i.test(text)) {
      const label = 'Original OEM';
      if (!seen.has(label)) {
        seen.add(label);
        bullets.push({ label, value: 'Yes' });
      }
      continue;
    }
    if (/^aftermarket$/i.test(text)) {
      const label = 'Aftermarket';
      if (!seen.has(label)) {
        seen.add(label);
        bullets.push({ label, value: 'Yes' });
      }
      continue;
    }

    const m = text.match(/^(.+?):\s*(.+)$/);
    if (!m) continue;
    const label = normalizeBulletLabel(m[1]);
    const value = m[2].trim();
    if (!label || !value || SKIP_BULLET_LABELS.test(label) || looksLikeFitmentBullet(label, value)) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    bullets.push({ label, value });
  }
  return bullets;
}

/** Parse <tr><td>label</td><td>value</td></tr> tables from competitor body_html. */
export function parseSpecsFromHtml(html) {
  const specs = {};
  for (const { label, value } of parseBulletsFromHtml(html)) {
    if (label && value) specs[label] = value;
  }

  const rows = [...(html || '').matchAll(/<tr[^>]*>[\s\S]*?<\/tr>/gi)];
  for (const row of rows) {
    const cells = [...row[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
      stripHtml(m[1]).replace(/\s+/g, ' ').trim()
    );
    if (cells.length >= 2 && cells[0] && cells[1]) {
      if (isFitmentTableRow(cells)) continue;
      const key = normalizeBulletLabel(cells[0]);
      const val = cells.slice(1).join(' / ').trim();
      if (key && val && key.length < 60 && !SKIP_BULLET_LABELS.test(key) && !looksLikeFitmentBullet(key, val)) {
        specs[key] = val;
      }
    }
  }

  const titleBlob = stripHtml(html);
  if (!specs['FCC ID']) {
    const fcc = titleBlob.match(
      /\b(KR5[A-Z0-9-]{2,}|HYQ[A-Z0-9-]{2,}|MLB[A-Z0-9-]{2,}|GQ4[A-Z0-9-]{2,}|M3N[A-Z0-9-]{2,}|N5F[A-Z0-9-]{2,}|OHT[A-Z0-9-]{2,}|SY5[A-Z0-9-]{2,})\b/i
    );
    if (fcc) specs['FCC ID'] = fcc[1].replace(/\s+/g, '-').toUpperCase();
  }

  return specs;
}

function buildSupplierBullets(specs, title, meta) {
  const map = new Map();

  const add = (label, value) => {
    if (!label || !value || SKIP_BULLET_LABELS.test(label)) return;
    const norm = normalizeBulletLabel(label);
    if (looksLikeFitmentBullet(norm, value)) return;
    const v = String(value).trim();
    if (!v || /^yes$/i.test(v) && norm === 'PN') return;
    const key = norm.toLowerCase();
    if (map.has(key)) return;
    map.set(key, { label: norm, value: v });
  };

  for (const [k, v] of Object.entries(specs)) add(k, v);

  if (!map.has('fcc id') && meta.fcc) add('FCC ID', meta.fcc.replace(/-+$/, ''));
  const pn = meta.pn || specs.PN;
  if (pn && !map.has('pn') && !map.has('replaces pn')) add('PN', String(pn).split(/\s*\/\s*/)[0]);
  if (!map.has('frequency') && meta.frequency) add('Frequency', meta.frequency.replace(/MHz/i, ' MHz'));
  if (!map.has('chip') && meta.chip) add('Chip', meta.chip);
  if (!map.has('buttons') && meta.buttons && /lock|unlock|trunk|panic|start/i.test(specs.Buttons || ''))
    add('Buttons', specs.Buttons);
  else if (!map.has('buttons') && specs.Buttons) add('Buttons', specs.Buttons);
  else if (!map.has('buttons') && meta.buttons && !/^\d+\s*button$/i.test(meta.buttons)) add('Buttons', meta.buttons);

  const ordered = [];
  const used = new Set();
  for (const label of BULLET_LABEL_ORDER) {
    const key = label.toLowerCase();
    if (map.has(key)) {
      ordered.push(map.get(key));
      used.add(key);
    }
  }
  for (const [key, entry] of map) {
    if (!used.has(key)) ordered.push(entry);
  }
  return ordered;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function parseTitleMetadata(title) {
  const t = String(title || '').trim();
  const meta = {};

  let m = t.match(/FCC:\s*([A-Z0-9][A-Z0-9\s-]{3,})/i);
  if (m) meta.fcc = m[1].replace(/\s+/g, '-').replace(/\|.*$/, '').replace(/-+$/, '').trim();
  if (!meta.fcc) {
    m =
      t.match(/\bfor\s+FCC:\s*([A-Z0-9-]+)/i) ||
      t.match(/\bFor\s+([A-Z]{2,5}[A-Z0-9-]{2,})\b/i) ||
      t.match(
        /(?:^|[^A-Z0-9-])(KR5[A-Z0-9-]+|HYQ4?[A-Z0-9-]*|HYQ[A-Z0-9-]+|MLB[A-Z0-9-]+|GQ4[A-Z0-9-]+|M3N[A-Z0-9-]+|N5F[A-Z0-9-]+|OHT[A-Z0-9-]+|SY5[A-Z0-9-]+|PLN[A-Z0-9-]+|KPU[A-Z0-9-]+|CWT[A-Z0-9-]+|WAZ[A-Z0-9-]+|OUC[A-Z0-9-]+)\b/i
      );
    if (m) meta.fcc = m[1].replace(/\s+/g, '-').toUpperCase();
  }

  m = t.match(/(\d+)\s*[- ]?Button/i);
  if (m) meta.buttons = `${m[1]} Button`;

  m = t.match(/(\d{3})\s*MHz/i);
  if (m) meta.frequency = `${m[1]}MHz`;

  m = t.match(/\b(ID46|ID48|4A|8A)\s*Chip\b/i);
  if (m) meta.chip = m[1];

  m = t.match(/PN:\s*([^\s|/]+)/i);
  if (m) meta.pn = m[1].replace(/^for\s+/i, '');
  if (!meta.pn) {
    m = t.match(/\/\s*PN:\s*([A-Z0-9-]+)/i);
    if (m) meta.pn = m[1];
  }
  if (!meta.pn) {
    m = t.match(/\((\d{5,}[A-Z0-9-]*)\)/);
    if (m) meta.pn = m[1];
  }
  if (!meta.pn) {
    m = t.match(/\b(\d{5,}[A-Z]{1,3}\d?)\b/);
    if (m) meta.pn = m[1];
  }

  if (/proximity\s+smart/i.test(t)) meta.keyType = 'Proximity Smart Key';
  else if (/smart\s*key/i.test(t)) meta.keyType = 'Smart Key';
  else if (/flip/i.test(t)) meta.keyType = 'Flip Remote Key';
  else if (/remote\s*head/i.test(t)) meta.keyType = 'Remote Head Key';
  else if (/keyless\s*entry/i.test(t)) meta.keyType = 'Keyless Entry Remote';
  else meta.keyType = 'Remote Key';

  m = t.match(/(19|20)\d{2}\s*-\s*((19|20)\d{2})/);
  if (m) meta.yearRange = `${m[0].replace(/\s/g, '')}`;

  return meta;
}

function bullet(label, value) {
  if (!value) return '';
  return `<li><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</li>`;
}

function compressYearRanges(years) {
  const ys = [...new Set(years.map(Number).filter((y) => y >= 1980 && y <= 2035))].sort((a, b) => a - b);
  if (!ys.length) return '';
  const ranges = [];
  let start = ys[0];
  let prev = ys[0];
  for (let i = 1; i < ys.length; i++) {
    if (ys[i] === prev + 1) prev = ys[i];
    else {
      ranges.push(start === prev ? String(start) : `${start}-${prev}`);
      start = prev = ys[i];
    }
  }
  ranges.push(start === prev ? String(start) : `${start}-${prev}`);
  return ranges.join(', ');
}

export function fitmentRowsFromCsv(csvText, handle) {
  const rows = [];
  const needle = `>>${handle}$$$`;
  for (const line of csvText.split(/\r?\n/)) {
    if (!line.includes(needle)) continue;
    const parts = parseCsvLine(line);
    if (parts.length < 4) continue;
    const make = cleanField(parts[0]);
    const rawModel = cleanField(parts[1]);
    const year = Number(cleanField(parts[2]));
    const model = sanitizeFitmentModel(rawModel, make);
    if (!make || !model || !year) continue;
    rows.push({ make, model, year });
  }
  return consolidateFitmentEntries(rows);
}

function detectMakesInText(text) {
  const low = String(text || '').toLowerCase();
  const found = [];
  const sorted = [...TITLE_MAKES].sort((a, b) => b.length - a.length);
  for (const mk of sorted) {
    if (low.includes(mk.toLowerCase())) {
      const norm = mk === 'Mercedes-Benz' ? 'Mercedes' : mk;
      if (!found.includes(norm)) found.push(norm);
    }
  }
  return found;
}

/** Remove pack qty and leading year span from supplier-style titles. */
export function stripSupplierTitlePrefix(title) {
  return String(title || '')
    .trim()
    .replace(/^\d+\s*x\s+/i, '')
    .replace(/^(19|20)\d{2}\s*-\s*((19|20)\d{2})\s+/i, '')
    .trim();
}

function pickButtons(meta, specs) {
  if (meta.buttons && /\d+\s*-?\s*button/i.test(meta.buttons)) return meta.buttons;
  const sb = specs.Buttons || specs.Button || '';
  if (/\d+\s*-?\s*button/i.test(sb)) return sb;
  return meta.buttons || '';
}

function formatTitleSpecPart(meta, specs) {
  const buttons = pickButtons(meta, specs);
  const freq = meta.frequency || specs.Frequency || '';
  const chip = meta.chip || specs.Chip || '';
  const bits = [];
  if (buttons) bits.push(buttons.replace(/\s*button/i, '-Button'));
  if (freq) bits.push(freq);
  if (chip) bits.push(`${chip} Chip`);
  return bits.length ? ` (${bits.join(', ')})` : '';
}

/**
 * House title: FCC: … | Key Type (specs) for Make(s) Year | PN: …
 * Strips leading "10 x", "1995-2003", etc. from supplier imports.
 */
export function buildCatalogTitle(rawTitle, specs = {}) {
  const meta = parseTitleMetadata(rawTitle);
  let t = stripSupplierTitlePrefix(rawTitle);

  if (/^ABRITES\b/i.test(t) || /^ABRITES\b/i.test(rawTitle)) {
    return t.replace(/\s*\|\s*Aftermarket\s*$/i, '').replace(/\s+/g, ' ').trim();
  }

  if (/^FCC:\s*/i.test(t)) {
    t = t.replace(/^(19|20)\d{2}\s*-\s*((19|20)\d{2})\s+/i, '');
    return t.replace(/\s*\|\s*Aftermarket\s*$/i, '').replace(/\s+/g, ' ').trim();
  }

  let fcc = (specs['FCC ID'] || specs.FCC || specs['FCC#'] || meta.fcc || '')
    .replace(/\s+/g, '-')
    .replace(/^replaces-?/i, '');
  const pn = (specs['Part Number'] || specs['Part Numbers'] || specs.PN || meta.pn || '');
  let yearRange = meta.yearRange || '';
  if (!yearRange) {
    const ym = String(rawTitle || '').match(/^(19|20)\d{2}\s*-\s*((19|20)\d{2})/);
    if (ym) yearRange = ym[0].replace(/\s/g, '');
  }

  t = stripSupplierTitlePrefix(t);
  const makes = detectMakesInText(t);
  const makeStr = makes.length ? makes.join(' & ') : '';
  const keyType = meta.keyType || specs['Key type'] || 'Remote Key';

  if (/transponder/i.test(rawTitle) && /HU\d+/i.test(rawTitle)) {
    const hu = rawTitle.match(/\b(HU\d+[A-Z0-9]*)\b/i)?.[1] || '';
    const yr = yearRange ? ` ${yearRange}` : '';
    const base = `Transponder key (${hu}) for BMW${yr}`.replace(/\s+/g, ' ').trim();
    return base;
  }

  if (/emergency\s+key\s+blade/i.test(rawTitle)) {
    const blade = rawTitle.match(/\b(HU\d+[A-Z0-9]*)\b/i)?.[1] || '';
    const yr = yearRange ? ` ${yearRange}` : '';
    return `Emergency key blade${blade ? ` (${blade})` : ''} for ${makeStr || 'vehicle'}${yr}`.trim();
  }

  const parts = [];
  if (fcc) parts.push(`FCC: ${fcc}`);
  const forBit = makeStr
    ? `${keyType} for ${makeStr}${yearRange ? ` ${yearRange}` : ''}`
    : `${keyType}${yearRange ? ` for ${yearRange}` : ''}`;
  parts.push(forBit.trim());
  const cleanPn = String(pn || '')
    .split(/\s*\/\s*/)[0]
    .replace(/^for\s+/i, '')
    .trim();
  if (cleanPn && !/^for\b/i.test(cleanPn)) parts.push(`PN: ${cleanPn}`);

  if (!fcc && !pn && /oem|aftermarket|refurb/i.test(rawTitle)) {
    return stripSupplierTitlePrefix(rawTitle)
      .replace(/\s*\|\s*Aftermarket\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  return parts.join(' | ');
}

function buildFitmentTable(entries) {
  const groups = new Map();
  for (const e of entries) {
    const k = `${e.make}|${e.model}`;
    if (!groups.has(k)) groups.set(k, { make: e.make, model: e.model, years: [] });
    groups.get(k).years.push(e.year);
  }
  const sorted = [...groups.values()].sort(
    (a, b) => a.make.localeCompare(b.make) || a.model.localeCompare(b.model)
  );
  if (!sorted.length) return { table: '', note: '' };

  const trs = sorted
    .map((g) => {
      const yr = compressYearRanges(g.years);
      return `<tr><td>${escapeHtml(g.make)}</td><td>${escapeHtml(g.model)}</td><td>${escapeHtml(yr)}</td></tr>`;
    })
    .join('');

  const table = `<table><thead><tr><th>Make</th><th>Model</th><th>Year range</th></tr></thead><tbody>${trs}</tbody></table>`;
  const note =
    sorted.length > 12
      ? 'Note: Confirm compatibility by FCC ID, part number, and vehicle options before programming.'
      : '';
  return { table, note };
}

function primaryVehicle(fitmentEntries, title) {
  if (fitmentEntries.length) {
    const f = fitmentEntries[0];
    return { make: f.make, model: f.model, years: compressYearRanges(fitmentEntries.filter((e) => e.make === f.make && e.model === f.model).map((e) => e.year)) };
  }
  const makes = detectMakesInText(title);
  return { make: makes[0] || '', model: '', years: parseTitleMetadata(title).yearRange || '' };
}

function productTypePhrase(title) {
  if (/lishi/i.test(title)) return 'LISHI lock tool';
  if (/programmer|diagnostic|autel|vvdi/i.test(title)) return 'key programming tool';
  if (/shell\b/i.test(title)) return 'remote key shell';
  if (/emergency\s+key\s+blade|key\s+blade/i.test(title)) return 'emergency key blade';
  if (/smart|proximity|push\s*start/i.test(title)) return 'smart key';
  if (/flip/i.test(title)) return 'flip remote key';
  if (/remote\s*head/i.test(title)) return 'remote head key';
  if (/transponder/i.test(title)) return 'transponder key';
  if (/fobik/i.test(title)) return 'FOBIK remote key';
  if (/remote|fob|keyless/i.test(title)) return 'remote key';
  return 'automotive key';
}

function useCasePhrase(title) {
  if (/lishi/i.test(title)) {
    return 'lock decoding, picking practice, and key-generation workflows where the keyway matches the job';
  }
  if (/programmer|diagnostic/i.test(title)) {
    return 'immobilizer programming, remote pairing, and diagnostic service on the bench';
  }
  if (/shell\b/i.test(title)) {
    return 'shell swaps, worn housing repairs, and spare remote rebuilds';
  }
  if (/emergency\s+key\s+blade|key\s+blade/i.test(title)) {
    return 'blade replacement, spare-key copies, and emergency key service';
  }
  if (/smart|proximity|push\s*start/i.test(title)) {
    return 'push-start replacement, spare-key work, and all-keys-lost service where a reliable proximity fob is required';
  }
  if (/flip|remote\s*head/i.test(title)) {
    return 'remote replacement, spare-key orders, and everyday keyless-entry repair';
  }
  if (/transponder/i.test(title)) {
    return 'cut-and-program jobs, spare keys, and immobilizer-related replacement work';
  }
  return 'remote replacement, spare-key orders, and professional key programming workflows';
}

function trimWords(text, min, max) {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= max) return words.join(' ');
  return words.slice(0, max).join(' ');
}

/** Single opening paragraph (50–85 words): product-focused SEO, no store marketing. */
function buildOpeningParagraph(title, meta, fitmentEntries) {
  const { make, model, years } = primaryVehicle(fitmentEntries, title);
  const vehicle = [make, model].filter(Boolean).join(' ');
  const yr = years || meta.yearRange || '';
  const yrPhrase = yr ? ` ${yr}` : '';
  const productType = productTypePhrase(title);
  const useCases = useCasePhrase(title);
  const localOptions = [
    'for Hawaii locksmith work',
    'for Oahu service calls',
    'for Honolulu-area key replacement jobs',
  ];
  const local = localOptions[[...`${title}${vehicle}`].reduce((n, c) => n + c.charCodeAt(0), 0) % localOptions.length];

  let text;
  if (vehicle) {
    text = `This ${vehicle}${yrPhrase} ${productType} is built for ${useCases}. It gives locksmiths and repair specialists a clean, programming-ready option for customer-ready key fob jobs ${local}, with a practical fit for bench prep, mobile service, and same-day replacement work when the vehicle application matches.`;
  } else {
    text = `This ${productType} is built for ${useCases}. It gives locksmiths and repair specialists a dependable replacement option for customer-ready installs ${local}, with a practical fit for bench prep, mobile service, and same-day replacement work when the application and programming path match the job.`;
  }

  let words = text.split(/\s+/).filter(Boolean);
  if (words.length < 50) {
    text += ' Verify the vehicle, ignition style, and programming requirements before cutting or pairing.';
    words = text.split(/\s+/).filter(Boolean);
  }
  return `<p>${escapeHtml(trimWords(text, 50, 85))}</p>`;
}

/**
 * HTML body per CURSOR_SHOPIFY_PRODUCT_PROMPT_FIXED: one product paragraph, bullets, table, optional Note.
 */
export function buildCatalogDescription(title, specs = {}, fitmentEntries = [], options = {}) {
  const meta = parseTitleMetadata(title);
  const supplierBullets = buildSupplierBullets(specs, title, meta);
  const ul = supplierBullets.length
    ? `<ul>${supplierBullets.map((b) => bullet(b.label, b.value)).join('')}</ul>`
    : '';

  const { table, note } = buildFitmentTable(fitmentEntries);
  const opening = buildOpeningParagraph(title, meta, fitmentEntries);
  const noteLine = note ? `<p>${escapeHtml(note)}</p>` : '';
  const noTableNote =
    !table && fitmentEntries.length === 0
      ? '<p>Note: Confirm compatibility by FCC ID, part number, and vehicle options before programming.</p>'
      : '';

  return `${opening}${ul}${table}${noteLine}${noTableNote}`;
}

export function buildMainlandDescription(title, specs, fitmentEntries = []) {
  return buildCatalogDescription(title, specs, fitmentEntries, { mainland: true });
}

export function deriveSku(competitorSku, specs, handle) {
  if (competitorSku && String(competitorSku).trim()) {
    return String(competitorSku).trim().slice(0, 64);
  }
  const fcc = (specs['FCC ID'] || specs.FCC || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
  const tail = handle.replace(/^gap-/, '').split('-').slice(-2).join('-').slice(0, 20);
  return `BKS-${fcc || 'KEY'}-${tail}`.slice(0, 64);
}

export function competitorHandleFromOurs(handle) {
  return handle.startsWith('gap-') ? handle.slice(4) : handle;
}
