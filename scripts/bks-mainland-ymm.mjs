/**
 * Parse Year / Make / Model from mainland product title + description.
 * Output rows for EasySearch CSV: Make,Model,Year,>>handle$$$p$$$1
 */

const MAKES = [
  'Mercedes-Benz',
  'Mercedes',
  'Land Rover',
  'Landrover',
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
  'Genesis',
  'Rivian',
  'Polestar',
  'Alfa Romeo',
];

const MODEL_ALIASES = {
  'f series': 'F-150',
  'f-series': 'F-150',
  'f 150': 'F-150',
  'f150': 'F-150',
  'ram 1500': '1500',
  'ram 2500': '2500',
  'ram 3500': '3500',
  'ram 4500': '4500',
  'ram 5500': '5500',
  'stinger gt': 'Stinger',
  transit: 'Transit',
  encore: 'Encore',
  '86': '86',
  '4runner': '4Runner',
  corolla: 'Corolla',
  camry: 'Camry',
  altima: 'Altima',
  maxima: 'Maxima',
  sorento: 'Sorento',
  vue: 'Vue',
  mazda6: 'Mazda6',
  'mazda 6': 'Mazda6',
  scionfrs: '86',
  'toyota86': '86',
  rangerover: 'Range Rover',
  'range rover': 'Range Rover',
  brz: 'BRZ',
  crv: 'CR-V',
  hrv: 'HR-V',
  frs: 'FR-S',
  'fr-s': 'FR-S',
  chr: 'C-HR',
  'c-hr': 'C-HR',
  gr86: 'GR86',
  cc: 'CC',
  qx4: 'QX4',
  s40: 'S40',
  s60: 'S60',
  s80: 'S80',
  c70: 'C70',
  'c40 recharge': 'C40',
  'c40': 'C40',
  ec40: 'XC40',
  ex40: 'XC40',
  '3 series': '3 Series',
  '5 series': '5 Series',
  'transit connect head': 'Transit Connect',
  'transit connect': 'Transit Connect',
  'xf xj xk': 'XF',
  stinger: 'Stinger',
  mazda6: 'Mazda6',
  'mazda 6': 'Mazda6',
  'mazda 3': 'Mazda3',
  mazda3: 'Mazda3',
  cx30: 'CX-30',
  'cx-30': 'CX-30',
  cx50: 'CX-50',
  'cx-50': 'CX-50',
  cx3: 'CX-3',
  'cx-3': 'CX-3',
  cx5: 'CX-5',
  'cx-5': 'CX-5',
  cx7: 'CX-7',
  'cx-7': 'CX-7',
  cx9: 'CX-9',
  'cx-9': 'CX-9',
  forester: 'Forester',
  legacy: 'Legacy',
  impreza: 'Impreza',
  outback: 'Outback',
  'e-350': 'E-350',
  e350: 'E-350',
  'f-150': 'F-150',
  f150: 'F-150',
  fusion: 'Fusion',
  explorer: 'Explorer',
};

const INVALID_MODEL_RE =
  /honolulu|kapolei|oahu|best\s*key|logo|lonsdor|lt20|can be modified|technology package|standard|series g|series f|forester \d|m5 f|m\d f\d|added|also see|peps key|shell|emergency|head chip|keyless|entry|not titanium|proximity|flip$|^ram$|^land$|^head$|^ilx\s*tlx|rlx\s*ilx|all$|^lincoln$|^mazda$|^ford$|^toyota$|^kia$|^buick$|^dodge$|^landrover$|^land rover$|^jaguar$|^mercedes$|^transit connect head$/i;

export function isValidModel(model) {
  if (!model || (model.length < 2 && model !== '86') || model.length > 22) return false;
  if (INVALID_MODEL_RE.test(model)) return false;
  if (/^\d+$/.test(model) && model !== '86') return false;
  return true;
}

function escapeCsv(val) {
  const s = String(val ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function expandYears(raw) {
  const m = String(raw || '').match(/(19|20)\d{2}(?:\s*-\s*((19|20)\d{2}))?/);
  if (!m) return [];
  const start = Number(m[0].slice(0, 4));
  const end = m[2] ? Number(m[2]) : start;
  const out = [];
  for (let y = start; y <= end && y <= start + 25; y++) out.push(y);
  return out;
}

function detectMake(text) {
  const low = text.toLowerCase();
  const sorted = [...MAKES].sort((a, b) => b.length - a.length);
  for (const make of sorted) {
    if (low.includes(make.toLowerCase())) return make === 'Mercedes-Benz' ? 'Mercedes' : make;
  }
  return null;
}

/** Known vehicle lines — longest match first (Range Rover Sport before Range Rover). */
const BASE_MODELS_BY_MAKE = {
  Subaru: ['XV Crosstrek', 'Crosstrek', 'Forester', 'Outback', 'Impreza', 'Legacy', 'Ascent', 'BRZ', 'WRX', 'STI'],
  Ford: [
    'Transit Connect',
    'F-150',
    'Expedition',
    'Explorer',
    'Freestyle',
    'Five Hundred',
    'Mustang',
    'Fusion',
    'Taurus',
    'Escape',
    'Focus',
    'Fiesta',
    'Edge',
    'Flex',
  ],
  Acura: ['Integra', 'MDX', 'RDX', 'RLX', 'NSX', 'TLX', 'ILX', 'TL', 'TSX'],
  Buick: ['Enclave', 'Encore', 'Envision', 'LaCrosse', 'Regal', 'Verano', 'Allure', 'Terraza'],
  Cadillac: ['Escalade', 'DeVille', 'ATS', 'CTS', 'CT4', 'CT5', 'CT6', 'SRX', 'XTS', 'XT4', 'XT5', 'XT6'],
  Chevrolet: ['Silverado', 'Suburban', 'Tahoe', 'Traverse', 'Uplander', 'Camaro', 'Captiva', 'Cruze', 'Sonic', 'Aveo', 'Volt', 'Bolt', 'HHR', 'Malibu', 'Equinox'],
  Chrysler: ['Town & Country', 'PT Cruiser', 'Sebring', 'Neon', '200', '300', 'Aspen', 'Pacifica'],
  Dodge: ['Challenger', 'Charger', 'Durango', 'Dakota', 'Neon', 'Stratus', 'Journey', 'Dart', 'Ram'],
  Honda: ['Accord', 'Civic', 'Clarity', 'CR-V', 'HR-V', 'Fit', 'Odyssey', 'Pilot', 'Ridgeline', 'Element', 'Insight'],
  Hyundai: ['Genesis Coupe', 'Genesis Sedan', 'Elantra', 'Sonata', 'Ioniq', 'Kona', 'Nexo', 'Tucson', 'Santa Fe', 'Veloster'],
  Infiniti: ['QX80', 'QX60', 'QX56', 'QX50', 'QX30', 'Q60', 'Q50', 'JX', 'FX35', 'G37', 'G35', 'G25', 'M35'],
  Volvo: ['S40', 'S60', 'S80', 'C70', 'XC90', 'XC70', 'V70', 'V90', 'S90'],
  Kia: ['Optima', 'Forte', 'Rio', 'Soul', 'Niro', 'EV6', 'Sorento', 'Sportage', 'Sedona', 'Telluride'],
  Lexus: ['LX570', 'NX', 'LX', 'UX', 'TX', 'ISC', 'IS F', 'IS250', 'IS350', 'RX', 'ES', 'GS', 'LS'],
  Mazda: ['MX-5 Miata', 'MX-5', 'Miata', 'CX-30', 'CX-50', 'CX-3', 'CX-5', 'CX-7', 'CX-9', 'Mazda3', 'Mazda6', '3', '5', '6'],
  Mercedes: ['CLA-Class', 'CLS-Class', 'S-Class', 'SL-Class', 'ML-Class', 'GL-Class', 'C-Class', 'E-Class', '300 Series'],
  Nissan: ['Pathfinder', 'Frontier', 'Armada', 'Murano', 'Sentra', 'Altima', 'Maxima', 'Versa', 'Rogue', 'Titan', 'Xterra', 'NV'],
  Porsche: ['Panamera', 'Cayenne', 'Macan', 'Boxster', 'Cayman', '911'],
  Ram: ['Promaster 1500', 'Promaster 2500', 'Promaster 3500', '1500', '2500', '3500', '4500', '5500'],
  Scion: ['Corolla iM', 'FR-S', 'xD', 'xB', 'iQ', 'tC'],
  Toyota: ['Land Cruiser', 'Highlander', 'Sequoia', 'Avalon', 'Camry', 'Corolla', 'Solara', 'RAV4', 'Prius C', 'Prius V', 'Prius', 'T100', '4Runner'],
  Volkswagen: ['Jetta', 'Tiguan', 'Golf', 'GTI'],
  'Land Rover': ['Range Rover Sport', 'Range Rover', 'Discovery Sport', 'Discovery', 'Evoque', 'Defender'],
  Jaguar: ['F-Pace', 'XE', 'XF', 'XJ', 'XK', 'F-Type'],
};

const TRIM_TAIL_RE =
  /\s+(?:\d\.\dL\b.*|\d\.\d\s*L\b.*|L\d\b.*|6MT|5MT|CVT|AT|MT|AUTOMATIC|MANUAL|TURBO|HYBRID|w\/\s*.*|Driver\s*\d+|Base\s*Package|Base|Premium|Limited|Touring|Sport(?!\s*Rover)|Platinum|Lariat|XLT|SEL|LTZ|Package|A-Spec|PN|Gas|Flex|Prox.*|Spoiler.*|S\s+\d|SE\s+\d|ST\s+\d)$/i;

export function collapseBaseModel(model, make) {
  if (!model) return null;
  let m = String(model).trim().replace(/\s+/g, ' ');
  if (/^head$/i.test(m)) return null;

  const makeNorm = make === 'Landrover' ? 'Land Rover' : make;
  const bases = BASE_MODELS_BY_MAKE[makeNorm];
  if (bases) {
    const sorted = [...bases].sort((a, b) => b.length - a.length);
    for (const base of sorted) {
      const re = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (re.test(m)) return base;
    }
  }

  if (makeNorm === 'Subaru') {
    if (/^WRX/i.test(m)) return 'WRX';
    if (/^STI/i.test(m)) return 'STI';
  }
  if (makeNorm === 'Acura') {
    if (/^ILX/i.test(m)) return 'ILX';
    if (/^TLX/i.test(m)) return 'TLX';
  }

  let stripped = m;
  for (let i = 0; i < 6 && TRIM_TAIL_RE.test(stripped); i++) {
    stripped = stripped.replace(TRIM_TAIL_RE, '').trim();
  }
  stripped = stripped.replace(/\s+L\d\b.*$/i, '').replace(/\s+-\s+Gas.*$/i, '').trim();

  const words = stripped.split(/\s+/);
  const deduped = [];
  const seen = new Set();
  for (const w of words) {
    const k = w.toUpperCase();
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(w);
  }
  stripped = deduped.join(' ').trim();

  if (makeNorm === 'Subaru') {
    if (/^WRX/i.test(stripped)) return 'WRX';
    if (/^STI/i.test(stripped)) return 'STI';
  }
  if (makeNorm === 'Acura') {
    if (/^ILX/i.test(stripped)) return 'ILX';
    if (/^TLX/i.test(stripped)) return 'TLX';
  }

  return stripped || null;
}

/** Merge rows to unique make / base model / year. */
export function consolidateFitmentEntries(entries) {
  const map = new Map();
  for (const e of entries) {
    const model = collapseBaseModel(e.model, e.make) ?? sanitizeFitmentModel(e.model, e.make);
    if (!model || !isValidModel(model)) continue;
    const key = `${e.make}|${model}|${e.year}`;
    map.set(key, { make: e.make, model, year: e.year });
  }
  return [...map.values()];
}

function normalizeModel(model, make) {
  let m = model.trim().replace(/\s+/g, ' ');
  if (make) {
    const mk = String(make).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    m = m.replace(new RegExp(`^${mk}\\s+`, 'i'), '').trim();
  }
  const key = m.toLowerCase();
  if (MODEL_ALIASES[key]) return MODEL_ALIASES[key];
  if (make === 'Dodge' && /^ram\s*(\d{4})?/i.test(m)) {
    const n = m.match(/^ram\s*(\d{4})/i);
    return n ? n[1] : '1500';
  }
  if (make === 'Ram' && /^ram$/i.test(m)) return null;
  return m.replace(/\b(oem|smart|key|remote|pack|pack of \d+)\b/gi, '').trim() || m;
}

const MODEL_STOP = /\b(oem|smart|key|remote|fcc|transponder|button|pack|blade|insert|refurbished|aftermarket|for|hyq|sy5|mlb|kr55|n5f|gq4|oht|oem\d+)\b/i;

/** Strip years, FCC/PN tokens, and supplier noise from a model cell. */
export function sanitizeFitmentModel(model, make) {
  let m = String(model || '')
    .replace(/\b(19|20)\d{2}\s*-\s*((19|20)\d{2})\b/gi, ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(
      /\b(HYQ[A-Z0-9-]*|GQ4[A-Z0-9-]*|KR5[A-Z0-9-]*|MLB[A-Z0-9-]*|N5F[A-Z0-9-]*|OHT[A-Z0-9-]*|SY5[A-Z0-9-]*|TQ8[A-Z0-9-]*|M3N[A-Z0-9-]*|KPU[A-Z0-9-]*|CWT[A-Z0-9-]*|WAZ[A-Z0-9-]*|EHY[A-Z0-9-]*|OUC[A-Z0-9-]*|PLN[A-Z0-9-]*|PN[:\s]*[A-Z0-9-]+)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (!m || /fitment summary/i.test(m)) return null;
  m = m
    .replace(/^[–\-]\s*/u, '')
    .replace(/^(Ford|Nissan|Buick|Chevrolet|Saturn|GMC|Dodge|Ram|Infiniti|Lexus|Audi)\s+/i, '')
    .replace(/\bRECHARGE\b/gi, '')
    .replace(/\s+Quattro$/i, '')
    .replace(/\s+Flip$/i, '')
    .replace(/\s+PN$/i, '')
    .replace(/relay-\d+/i, 'Relay')
    .replace(/\s+/g, ' ')
    .trim();
  const makeNorm = make === 'Landrover' ? 'Land Rover' : make;
  m = normalizeModel(m, makeNorm);
  if (!m || !isValidModel(m)) return null;
  if (MODEL_STOP.test(m)) return null;
  if (/^HU\d+[A-Z0-9]*$/i.test(m)) return null;
  if (/\b(FOB|HYQ|TQ8|SY5|MLB|N5F|GQ4|OHT|BKS|OEM\d)\b/i.test(m)) return null;
  if (/^[A-Z0-9]{5,}(-[A-Z0-9]+)?\s*(new|oem)?$/i.test(m)) return null;
  if (/\b(xc90|s90|v90|v60|s60)\b.*\b(xc90|s90|v90|v60|s60)\b/i.test(m)) return null;
  return m;
}

function stripHtmlText(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** UHS/BKS: <ul><li>2021 Nissan Rogue</li></ul> under Compatible with… */
export function parseSupplierCompatList(html) {
  const entries = [];
  const re = /Compatible with the following[\s\S]*?<ul>([\s\S]*?)<\/ul>/gi;
  let block;
  while ((block = re.exec(html || ''))) {
    for (const li of block[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const trimmed = stripHtmlText(li[1]);
      if (!trimmed || !/(19|20)\d{2}/.test(trimmed)) continue;
      const years = expandYears(trimmed);
      const make = detectMake(trimmed);
      if (!make || !years.length) continue;
      let rest = trimmed.replace(/^(19|20)\d{2}(?:\s*-\s*(19|20)\d{2})?\s+/i, '');
      rest = rest.replace(new RegExp(`^${make}\\s+`, 'i'), '');
      const model = sanitizeFitmentModel(rest.split(/[|,;]/)[0], make);
      if (model) entries.push({ make, model, years });
    }
  }
  return entries;
}

function parseFromHandle(handle) {
  const parts = String(handle || '')
    .replace(/^gap-/, '')
    .split('-')
    .filter(Boolean);
  const entries = [];
  for (const makeName of MAKES) {
    const token = makeName.toLowerCase().replace(/\s+/g, '');
    const idx = parts.findIndex((p) => p === token || p === makeName.toLowerCase());
    if (idx < 0 || idx + 1 >= parts.length) continue;
    const candidate = parts[idx + 1];
    if (/^(19|20)\d{2}$/.test(candidate) || /button|oem|smart|remote|key|fcc|pn/i.test(candidate)) continue;
    const model = sanitizeFitmentModel(candidate, makeName === 'Mercedes-Benz' ? 'Mercedes' : makeName);
    if (model) {
      entries.push({
        make: makeName === 'Mercedes-Benz' ? 'Mercedes' : makeName,
        model,
        years: [],
      });
    }
  }
  return entries;
}

/** Gap import: competitor HTML + title/handle only (never Shopify SEO body). */
export function parseYmmForGapProduct(title, competitorHtml = '', handle = '') {
  const titleYears = expandYears(title);
  const groups = [];

  for (const e of parseSupplierCompatList(competitorHtml)) {
    groups.push({ make: e.make, model: e.model, years: e.years });
  }
  for (const e of parseFromTitle(title)) {
    const model = sanitizeFitmentModel(e.model, e.make);
    if (model) groups.push({ make: e.make, model, years: e.years });
  }
  for (const e of parseFromHandle(handle)) {
    groups.push({ make: e.make, model: e.model, years: titleYears.length ? titleYears : [] });
  }

  const dedup = new Map();
  for (const g of groups) {
    const years = g.years?.length ? g.years : titleYears;
    if (!years.length) continue;
    const model = sanitizeFitmentModel(g.model, g.make);
    if (!model) continue;
    for (const year of years) {
      dedup.set(`${g.make}|${model}|${year}`, { make: g.make, model, year });
    }
  }
  return [...dedup.values()];
}

function cleanModelPhrase(raw, make) {
  let m = raw
    .replace(/\b\d+\s*-?\s*button\b/gi, '')
    .replace(/\b\d+\s*pack\b/gi, '')
    .replace(/\b(19|20)\d{2}\s*-\s*((19|20)\d{2})\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = m.split(' ').filter((w) => w.length > 1 && !/^\d+$/.test(w) && !MODEL_STOP.test(w));
  m = parts.slice(0, 3).join(' ');
  return sanitizeFitmentModel(m, make);
}

function parseFromTitle(title) {
  const entries = [];
  const years = expandYears(title);
  if (!years.length) return entries;

  const makes = MAKES.filter((mk) => title.toLowerCase().includes(mk.toLowerCase()));
  const uniqueMakes = [...new Set(makes.map((m) => (m === 'Mercedes-Benz' ? 'Mercedes' : m)))];

  if (uniqueMakes.length === 0) return entries;

  // Multi-make blade/pack titles: fitment comes from description table only.
  if (uniqueMakes.length > 1 || /\bpack\b/i.test(title)) {
    if (uniqueMakes.length === 1) {
      const make = uniqueMakes[0];
      let rest = title.replace(/^(?:\d+\s*pack\s*-?\s*)?/i, '');
      rest = rest.replace(/^(19|20)\d{2}(?:\s*-\s*(19|20)\d{2})?\s+/i, '');
      rest = rest.replace(new RegExp(`\\b${make}\\b`, 'i'), ' ');
      const model = cleanModelPhrase(rest, make);
      if (model && !/\b(subaru|scion|toyota|ford|honda)\b/i.test(model)) {
        entries.push({ make, model, years });
      }
    }
    return entries;
  }

  const make = uniqueMakes[0];
  let rest = title.replace(/^(?:\d+\s*pack\s*-?\s*)?/i, '');
  rest = rest.replace(/^(19|20)\d{2}(?:\s*-\s*(19|20)\d{2})?\s+/i, '');
  rest = rest.replace(new RegExp(`\\b${make}\\b`, 'i'), ' ');
  rest = rest.replace(/\bfor\b/gi, ' ');
  const model = cleanModelPhrase(rest, make);
  if (model) entries.push({ make, model, years });
  return entries;
}

function parseCompatibilityTable(html) {
  const text = html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '\n');
  const entries = [];
  for (const line of text.split('\n')) {
    const trimmed = line.replace(/\s+/g, ' ').trim();
    if (/fitment summary|compatibility|vehicle fitment|oem part|part number|sku|fcc id|notes:/i.test(trimmed)) continue;
    if (!/(19|20)\d{2}/.test(trimmed)) continue;
    const years = expandYears(trimmed);
    const make = detectMake(trimmed);
    if (!make || !years.length) continue;
    let rest = trimmed.replace(/^(19|20)\d{2}(?:\s*-\s*(19|20)\d{2})?\s+/i, '');
    rest = rest.replace(new RegExp(`^${make}\\s+`, 'i'), '');
    const model = cleanModelPhrase(rest.split(/[|,;]/)[0], make);
    if (model) entries.push({ make, model, years });
  }
  return entries;
}

/** @returns {{ make: string, model: string, year: number }[]} */
export function parseYmmEntries(title, descriptionHtml = '') {
  const entries = [...parseFromTitle(title), ...parseCompatibilityTable(descriptionHtml || '')];

  const dedup = new Map();
  for (const e of entries) {
    for (const year of e.years) {
      const key = `${e.make}|${e.model}|${year}`;
      if (!dedup.has(key)) dedup.set(key, { make: e.make, model: e.model, year });
    }
  }
  return [...dedup.values()];
}

export function ymmRow(make, model, year, handle) {
  const link = `>>${handle}$$$p$$$1`;
  return [make, model, year, link].map(escapeCsv).join(',');
}

export function rowKey(make, model, year) {
  return `${make}|${model}|${year}`;
}

export function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQ = !inQ;
      continue;
    }
    if (c === ',' && !inQ) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out;
}

export function cleanField(val) {
  return String(val ?? '')
    .replace(/^"|"$/g, '')
    .trim();
}

export function parseExistingCsv(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const header = lines[0];
  const rows = new Map();
  for (const line of lines.slice(1)) {
    const parts = parseCsvLine(line);
    if (parts.length < 4) continue;
    const make = cleanField(parts[0]);
    const model = cleanField(parts[1]);
    const year = cleanField(parts[2]);
    const tail = parts.slice(3).join(',');
    if (!make || !model || !year || /fitment summary/i.test(model)) continue;
    const normalized = [make, model, year, tail].map(escapeCsv).join(',');
    rows.set(rowKey(make, model, year), normalized);
  }
  return { header, rows, lineCount: lines.length };
}
