/**
 * Fix YMM + titles + images for all bks-gap-import products.
 *   node scripts/bks-fix-all-gap-ymm.mjs --dry-run
 *   node scripts/bks-fix-all-gap-ymm.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  parseSpecsFromHtml,
  buildMainlandDescription,
  buildCatalogTitle,
  competitorHandleFromOurs,
} from './bks-mainland-content.mjs';
import {
  parseYmmForGapProduct,
  ymmRow,
  rowKey,
  parseExistingCsv,
} from './bks-mainland-ymm.mjs';
import { STORE } from './bks-shopify-rest.mjs';
import { FITMENT_30 } from './bks-fix-30-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const dryRun = process.argv.includes('--dry-run');

const SOURCES = [
  'https://bestkeysupply.com/products/',
  'https://uhs-hardware.com/products/',
];

const BAD_IMG =
  /coming.?soon|bkscoming|bestkeysupply|best\s*key\s*supply|placeholder|no.?image/i;

export const MANUAL_OVERRIDES = {
  'gap-volvo-2017-2026-4-button-smart-key-ygohuf8423-32425221-oem2739': [
    { make: 'Volvo', model: 'S60', years: yrs(2019, 2026) },
    { make: 'Volvo', model: 'S90', years: yrs(2017, 2026) },
    { make: 'Volvo', model: 'V60', years: yrs(2019, 2026) },
    { make: 'Volvo', model: 'V90', years: yrs(2017, 2026) },
    { make: 'Volvo', model: 'XC40', years: yrs(2018, 2026) },
    { make: 'Volvo', model: 'XC90', years: yrs(2016, 2026) },
    { make: 'Volvo', model: 'C40', years: yrs(2022, 2026) },
  ],
  'gap-volvo-s90xc90v90-oem-4button-smartkey-ygohuf8423-696rnl': [
    { make: 'Volvo', model: 'S90', years: yrs(2017, 2025) },
    { make: 'Volvo', model: 'V90', years: yrs(2017, 2025) },
    { make: 'Volvo', model: 'XC90', years: yrs(2016, 2025) },
  ],
  'gap-volvo-s90-xc90-v90-4button-shell-ygohuf8423-aftermarket-s433': [
    { make: 'Volvo', model: 'S90', years: yrs(2017, 2025) },
    { make: 'Volvo', model: 'V90', years: yrs(2017, 2025) },
    { make: 'Volvo', model: 'XC90', years: yrs(2016, 2025) },
  ],
  'gap-volvo-s90xc90v90-oem-4button-smartkey-ygohuf8423ms-motionsensor-1165rnl': [
    { make: 'Volvo', model: 'S90', years: yrs(2017, 2025) },
    { make: 'Volvo', model: 'V90', years: yrs(2017, 2025) },
    { make: 'Volvo', model: 'XC90', years: yrs(2016, 2025) },
  ],
  'gap-subaru-brz-4-button-smart-key-hyq14ahk-88835-fl032-oem2370': [
    { make: 'Subaru', model: 'BRZ', years: yrs(2017, 2025) },
  ],
  'gap-2015-2021-bmw-g-series-4-button-smart-key-9367401-01-n5f-id21a-black-oem-refurb': [
    { make: 'BMW', model: '3 Series', years: yrs(2015, 2020) },
    { make: 'BMW', model: '5 Series', years: yrs(2015, 2020) },
    { make: 'BMW', model: 'X3', years: yrs(2015, 2020) },
  ],
  'gap-ford-fusion-explorer-fseries-smartkey-m3na2c93142300-bks1104': [
    { make: 'Ford', model: 'Fusion', years: yrs(2017, 2020) },
    { make: 'Ford', model: 'Explorer', years: yrs(2017, 2023) },
    { make: 'Ford', model: 'F-150', years: yrs(2017, 2023) },
  ],
  'gap-1999-2009-subaru-4-button-keyless-entry-remote-pn-88036-xa010-nhvwb1u711-afterma': [
    { make: 'Subaru', model: 'Forester', years: yrs(1999, 2009) },
    { make: 'Subaru', model: 'Legacy', years: yrs(1999, 2009) },
    { make: 'Subaru', model: 'Impreza', years: yrs(1999, 2009) },
  ],
  'gap-2005-2008-subaru-2-button-keyless-entry-remote-pn-88036-fe041-nhvwb1u711-afterma': [
    { make: 'Subaru', model: 'Forester', years: yrs(2005, 2008) },
    { make: 'Subaru', model: 'Legacy', years: yrs(2005, 2008) },
  ],
  'gap-ford-e-350-2024-2025-3button-remote-2ach3wb1g0608-rc2z15k601a-oem2761': [
    { make: 'Ford', model: 'E-350', years: yrs(2024, 2025) },
  ],
  'gap-2010-2015-mazda-3-3-button-smart-key-pn-ehy5-67-5rya-wazx1t763ske11a04-o': [
    { make: 'Mazda', model: '3', years: yrs(2010, 2015) },
    { make: 'Mazda', model: 'CX-7', years: yrs(2010, 2015) },
    { make: 'Mazda', model: 'CX-9', years: yrs(2010, 2015) },
  ],
  'gap-2019-2020-nissan-4-button-smart-key-pn-285e3-9uf5b-s180144904-kr5txn7-rs': [
    { make: 'Nissan', model: 'Altima', years: yrs(2019, 2020) },
    { make: 'Nissan', model: 'Sentra', years: yrs(2019, 2020) },
  ],
  'gap-1996-1997-toyota-3-button-keyless-entry-remote-pn-08191-00922-bab237131-022-afte': [
    { make: 'Toyota', model: 'RAV4', years: yrs(1996, 1997) },
  ],
  'gap-1997-2005-audi-3-button-keyless-entry-remote-pn-8z0-837-231-p-myt8z0837231-315-m': [
    { make: 'Audi', model: 'A4', years: yrs(1997, 2005) },
  ],
  'gap-jaguar-kr55wk49244-478bks': [
    { make: 'Jaguar', model: 'XF', years: yrs(2007, 2015) },
    { make: 'Jaguar', model: 'XJ', years: yrs(2007, 2015) },
    { make: 'Jaguar', model: 'XK', years: yrs(2007, 2015) },
  ],
  'gap-toyota86-scionfrs-hyq12bel-gchip-490bks': [
    { make: 'Toyota', model: '86', years: yrs(2016, 2017) },
  ],
  'gap-hu58-bmw-transponder': [{ make: 'BMW', model: '3 Series', years: yrs(1995, 2003) }],
  'gap-2017-2020-buick-encore-5button-hyq4aa-oem1072': [{ make: 'Buick', model: 'Encore', years: yrs(2017, 2020) }],
  'gap-2003-2005-mazda6-kpu41805-oem867': [{ make: 'Mazda', model: 'Mazda6', years: yrs(2003, 2005) }],
  'gap-2019-2021-kia-stinger-gt-oem-4-button-smart-key-tq8-fob-4f17': [
    { make: 'Kia', model: 'Stinger', years: yrs(2019, 2021) },
  ],
  'gap-jaguar-landrover-rangerover-bks141': [
    { make: 'Land Rover', model: 'Range Rover', years: yrs(2011, 2020) },
    { make: 'Jaguar', model: 'XF', years: yrs(2011, 2020) },
  ],
  'gap-2018-2022-acura-ilx-tlx-4-button-smart-key-pn-72147-tx6-a32-kr5v2x-oem': [
    { make: 'Acura', model: 'ILX', years: yrs(2018, 2022) },
    { make: 'Acura', model: 'TLX', years: yrs(2018, 2022) },
  ],
  'gap-2019-2021-dodge-ram-2500-3500-4500-5500-4button-gq476t-oem574': [
    { make: 'Ram', model: '2500', years: yrs(2019, 2021) },
    { make: 'Ram', model: '3500', years: yrs(2019, 2021) },
    { make: 'Ram', model: '4500', years: yrs(2019, 2021) },
    { make: 'Ram', model: '5500', years: yrs(2019, 2021) },
  ],
  'gap-2019-2021-dodge-ram-2500-3500-5button-smart-key-gq476t-oem571': [
    { make: 'Ram', model: '2500', years: yrs(2019, 2021) },
    { make: 'Ram', model: '3500', years: yrs(2019, 2021) },
  ],
  'gap-ram-1500-limited-6button-smartkey-oht4882056-oem572': [
    { make: 'Ram', model: '1500', years: yrs(2019, 2024) },
  ],
  'gap-2019-2021-dodge-ram-1500-5button-oht4882056-oem578': [
    { make: 'Ram', model: '1500', years: yrs(2019, 2021) },
  ],
  'gap-2019-2020-dodge-ram-limited-2500-5button-smart-key-gq476t-oem570': [
    { make: 'Ram', model: '2500', years: yrs(2019, 2024) },
  ],
  'gap-2006-2012-ford-4-button-remote-head-key-pn-164-r7040-oucd6000022-oem-recase': [
    { make: 'Ford', model: 'Edge', years: yrs(2006, 2012) },
    { make: 'Ford', model: 'Escape', years: yrs(2006, 2012) },
    { make: 'Ford', model: 'Five Hundred', years: yrs(2006, 2012) },
    { make: 'Ford', model: 'Explorer', years: yrs(2006, 2012) },
    { make: 'Ford', model: 'Fusion', years: yrs(2006, 2012) },
    { make: 'Ford', model: 'Flex', years: yrs(2006, 2012) },
    { make: 'Ford', model: 'Expedition', years: yrs(2006, 2012) },
    { make: 'Ford', model: 'Mustang', years: yrs(2006, 2012) },
    { make: 'Ford', model: 'Taurus', years: yrs(2006, 2012) },
    { make: 'Ford', model: 'Focus', years: yrs(2006, 2012) },
    { make: 'Ford', model: 'Freestyle', years: yrs(2006, 2012) },
  ],
  'gap-2005-2018-nissan-3-button-keyless-entry-remote-pn-28268-ea000-cwtwb1u415-oem': [
    { make: 'Nissan', model: 'Armada', years: yrs(2005, 2018) },
    { make: 'Nissan', model: 'Frontier', years: yrs(2005, 2018) },
    { make: 'Nissan', model: 'Murano', years: yrs(2005, 2018) },
    { make: 'Nissan', model: 'NV', years: yrs(2005, 2018) },
    { make: 'Nissan', model: 'Pathfinder', years: yrs(2005, 2018) },
    { make: 'Nissan', model: 'Sentra', years: yrs(2005, 2018) },
    { make: 'Nissan', model: 'Titan', years: yrs(2005, 2018) },
    { make: 'Nissan', model: 'Versa', years: yrs(2005, 2018) },
    { make: 'Nissan', model: 'Xterra', years: yrs(2005, 2018) },
  ],
  'gap-2005-2011-gm-3-button-keyless-entry-remote-pn-5927411-kobgt04a-strattec': [
    { make: 'Buick', model: 'Terraza', years: yrs(2005, 2011) },
    { make: 'Chevrolet', model: 'Uplander', years: yrs(2005, 2011) },
    { make: 'Chevrolet', model: 'HHR', years: yrs(2005, 2011) },
    { make: 'Saturn', model: 'Relay', years: yrs(2005, 2011) },
  ],
  'gap-10-x-2005-2011-gm-3-button-keyless-entry-remote-pn-15777636-kobgt04a-oem-recase': [
    { make: 'Buick', model: 'Terraza', years: yrs(2005, 2011) },
    { make: 'Chevrolet', model: 'Uplander', years: yrs(2005, 2011) },
    { make: 'Chevrolet', model: 'HHR', years: yrs(2005, 2011) },
    { make: 'Saturn', model: 'Relay', years: yrs(2005, 2011) },
  ],
  'gap-ilco-lookalike-jaguar-landrover-5button-remote-prxjag5b1-la110': [
    { make: 'Jaguar', model: 'XF', years: yrs(2010, 2018) },
    { make: 'Land Rover', model: 'Range Rover', years: yrs(2010, 2018) },
  ],
  'gap-toyota-4runner-1996-2004-4-button-remote-bab237131-056-0819100871-oem2781': [
    { make: 'Toyota', model: '4Runner', years: yrs(1996, 2004) },
  ],
  'gap-2011-2014-subaru-4-button-keyless-entry-remote-88036-fg030-cwtwb1u819-aftermarke': [
    { make: 'Subaru', model: 'Forester', years: yrs(2011, 2014) },
    { make: 'Subaru', model: 'Legacy', years: yrs(2011, 2014) },
    { make: 'Subaru', model: 'Outback', years: yrs(2011, 2014) },
  ],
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
  'gap-2007-2015-nissan-infiniti-4-button-smart-key-pn-285e3-jk62a-kr55wk48903-kr55wk49': [
    { make: 'Nissan', model: 'Altima', years: yrs(2007, 2015) },
    { make: 'Nissan', model: 'Maxima', years: yrs(2007, 2015) },
    { make: 'Infiniti', model: 'G37', years: yrs(2007, 2015) },
    { make: 'Infiniti', model: 'QX56', years: yrs(2007, 2015) },
  ],
  'gap-10-x-1992-1998-ford-mercury-lincoln-mazda-4-button-keyless-entry-remote-pn-31651': [
    { make: 'Ford', model: 'Explorer', years: yrs(1992, 1998) },
    { make: 'Ford', model: 'F-150', years: yrs(1992, 1998) },
    { make: 'Mercury', model: 'Grand Marquis', years: yrs(1992, 1998) },
    { make: 'Lincoln', model: 'Town Car', years: yrs(1992, 1998) },
    { make: 'Mazda', model: 'B-Series', years: yrs(1992, 1998) },
  ],
  'gap-2011-2019-jaguar-land-rover-5-button-smart-key-pn-5e0b40287-kobjtf10a-315-mhz-af': [
    { make: 'Jaguar', model: 'XF', years: yrs(2011, 2019) },
    { make: 'Jaguar', model: 'XE', years: yrs(2015, 2019) },
    { make: 'Jaguar', model: 'F-Pace', years: yrs(2016, 2019) },
    { make: 'Land Rover', model: 'Range Rover', years: yrs(2011, 2019) },
    { make: 'Land Rover', model: 'Discovery Sport', years: yrs(2014, 2019) },
  ],
};

const MANUAL = { ...FITMENT_30, ...MANUAL_OVERRIDES };

/** No vehicle YMM — tools, emergency blades, accessories */
export const SKIP_YMM = new Set([
  'gap-2011-2019-ford-emergency-key-blade-hu101',
  'gap-2013-2021-ford-lincoln-emergency-keyblade-hu101-bksb33',
  'gap-2021-buick-emergency-key-blade-insert',
  'gap-abrites-video-in-motion-can-filter-125k-p570',
  'gap-avdi-cable-14-pins-round-diagnostic-connector-mercedes-sprinter-p638',
  'gap-avdi-cable-instrument-cluster-mercedes-w203-w209-w211-w219-p640',
  'gap-abrites-mercedes-actros-jumper-cable-p653',
  'gap-abrites-esl-emulator-mercedes-p567',
  'gap-abrites-video-in-motion-can-filter-500k-p571',
  'gap-mercedes-odometer-calibration-emulator-w204-w212w205-w117-w176-w246-p572',
  'gap-abrites-esl-emulator-mercedes-benz-w204-w207-w212-connector-p574',
  'gap-landrover-kobjxf18a-emergencykey-614bks',
  'gap-bmw-7series-lx8766s-481bks',
  'gap-kia-oem-smart-key-insert-sheath-b360',
  'gap-2020-2025-lexus-3-button-smart-key-hyq14fbz-aftermarket',
  'gap-2017-2020-lexus-lt20-07-8a-pcb-board-smart-key-for-lonsdor-k518s-k518ise-kh100-s',
  'gap-2018-2021-jaguar-land-rover-can-be-modified-rke-and-pke-functions-315mhz-433mhz',
]);

function yrs(a, b) {
  const out = [];
  for (let y = a; y <= b; y++) out.push(y);
  return out;
}

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `fix-${id}.graphql`);
  const vPath = path.join(TMP, `fix-${id}.json`);
  fs.writeFileSync(qPath, query.trim());
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} --allow-mutations --json`,
    { encoding: 'utf8', maxBuffer: 30 * 1024 * 1024, timeout: 120000 }
  );
  try {
    fs.unlinkSync(qPath);
    if (fs.existsSync(vPath)) fs.unlinkSync(vPath);
  } catch (_) {}
  const payload = JSON.parse(out);
  if (payload.errors?.length) throw new Error(JSON.stringify(payload.errors));
  return payload.data ?? payload;
}

function listGapProducts() {
  const all = [];
  let cursor = null;
  for (let i = 0; i < 15; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100, query: "tag:bks-gap-import"${after}) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id handle title
          media(first: 3) { nodes { id preview { image { url } } } }
        }
      }
    }`);
    all.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return all;
}

async function fetchCompetitor(handle) {
  const comp = competitorHandleFromOurs(handle);
  for (const base of SOURCES) {
    try {
      const res = await fetch(`${base}${comp}.json`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (data.product) return data.product;
    } catch (_) {}
  }
  return null;
}

function fitmentToRows(handle, groups) {
  const rows = [];
  for (const g of groups) {
    for (const year of g.years) {
      rows.push({ make: g.make, model: g.model, year });
    }
  }
  return rows;
}

function manualToRows(handle) {
  const specs = MANUAL[handle];
  if (!specs) return [];
  return fitmentToRows(
    handle,
    specs.map((s) => ({ make: s.make, model: s.model, years: s.years }))
  );
}

function purgeGapRows(rows) {
  let removed = 0;
  for (const [key, line] of [...rows.entries()]) {
    if (/>>(gap-[^$]+)/.test(line)) {
      rows.delete(key);
      removed++;
    }
  }
  return removed;
}

function isBadImage(url) {
  return !url || BAD_IMG.test(url);
}

async function main() {
  const products = listGapProducts();
  console.log(`Gap products: ${products.length}`);

  const fitmentByHandle = new Map();
  const skipped = [];
  const report = [];

  for (const p of products) {
    if (SKIP_YMM.has(p.handle)) {
      skipped.push(p.handle);
      continue;
    }
    const comp = await fetchCompetitor(p.handle);
    const compTitle = comp?.title?.trim() || p.title;
    const compHtml = comp?.body_html || '';

    let ymm = MANUAL[p.handle] ? manualToRows(p.handle) : parseYmmForGapProduct(compTitle, compHtml, p.handle);
    ymm = consolidateFitmentEntries(ymm);
    if (!ymm.length) {
      skipped.push(p.handle);
      continue;
    }

    const groups = new Map();
    for (const r of ymm) {
      const k = `${r.make}|${r.model}`;
      if (!groups.has(k)) groups.set(k, { make: r.make, model: r.model, years: [] });
      groups.get(k).years.push(r.year);
    }
    fitmentByHandle.set(
      p.handle,
      [...groups.values()].map((g) => ({
        make: g.make,
        model: g.model,
        years: [...new Set(g.years)].sort((a, b) => a - b),
      }))
    );
    report.push({
      handle: p.handle,
      models: [...groups.keys()].join(', '),
      years: ymm.length,
    });
  }

  console.log(`Fitment OK: ${fitmentByHandle.size}, skipped: ${skipped.length}`);
  if (skipped.length) console.log('Skipped:', skipped.join(', '));

  const { header, rows } = parseExistingCsv(fs.readFileSync(CSV_PATH, 'utf8'));
  const removed = purgeGapRows(rows);
  let added = 0;
  for (const [handle, groups] of fitmentByHandle) {
    for (const g of groups) {
      for (const year of g.years) {
        rows.set(rowKey(g.make, g.model, year), ymmRow(g.make, g.model, year, handle));
        added++;
      }
    }
  }

  if (!dryRun) {
    fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
    console.log(`CSV: removed ${removed} gap rows, added ${added}`);
  } else {
    console.log(`[dry-run] would remove ${removed}, add ${added}`);
  }

  let imgFixed = 0;
  let updated = 0;
  for (const p of products) {
    if (!fitmentByHandle.has(p.handle)) continue;
    const comp = await fetchCompetitor(p.handle);
    const specs = parseSpecsFromHtml(comp?.body_html || '');
    const newTitle = buildCatalogTitle(comp?.title?.trim() || p.title, specs);
    const ymmList = fitmentByHandle.get(p.handle).flatMap((g) =>
      g.years.map((year) => ({ make: g.make, model: g.model, year }))
    );
    const desc = buildMainlandDescription(newTitle, specs, ymmList);

    const ourImg = p.media?.nodes?.[0]?.preview?.image?.url || '';
    const compImg = comp?.images?.[0]?.src || '';
    const needImgFix = isBadImage(ourImg);
    const goodCompImg = compImg && !isBadImage(compImg);

    if (dryRun) {
      if (needImgFix) console.log('[dry-img]', p.handle, goodCompImg ? 'replace' : 'remove');
      continue;
    }

    try {
      if (needImgFix && goodCompImg) {
        if (p.media?.nodes?.length) {
          const mediaIds = p.media.nodes.map((n) => n.id).filter(Boolean);
          shopifyGql(
            `mutation ($productId: ID!, $mediaIds: [ID!]!) {
              productDeleteMedia(productId: $productId, mediaIds: $mediaIds) {
                deletedMediaIds
                userErrors { message }
              }
            }`,
            { productId: p.id, mediaIds }
          );
        }
        shopifyGql(
          `mutation ($productId: ID!, $media: [CreateMediaInput!]!) {
            productCreateMedia(productId: $productId, media: $media) {
              media { id }
              mediaUserErrors { field message }
            }
          }`,
          {
            productId: p.id,
            media: [{ originalSource: compImg, mediaContentType: 'IMAGE' }],
          }
        );
        imgFixed++;
      } else if (needImgFix && p.media?.nodes?.length) {
        const mediaIds = p.media.nodes.map((n) => n.id).filter(Boolean);
        if (mediaIds.length) {
          shopifyGql(
            `mutation ($productId: ID!, $mediaIds: [ID!]!) {
              productDeleteMedia(productId: $productId, mediaIds: $mediaIds) {
                deletedMediaIds
                userErrors { message }
              }
            }`,
            { productId: p.id, mediaIds }
          );
          imgFixed++;
        }
      }

      shopifyGql(
        `mutation ($input: ProductInput!) {
          productUpdate(input: $input) {
            product { handle }
            userErrors { message }
          }
        }`,
        { input: { id: p.id, title: newTitle, descriptionHtml: desc } }
      );
      updated++;
      await new Promise((r) => setTimeout(r, 400));
    } catch (e) {
      console.warn('[upd-skip]', p.handle, e.message?.slice(0, 100));
    }
  }

  if (!dryRun && updated) {
    console.log(`Products updated: ${updated}, images fixed: ${imgFixed}`);
    execSync(
      `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
      { stdio: 'inherit', encoding: 'utf8', timeout: 600000 }
    );
  }

  const reportPath = path.join(__dirname, 'data', 'fix-gap-ymm-report.json');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(
    reportPath,
    JSON.stringify({ report, skipped, removed, added, updated, imgFixed }, null, 2),
    'utf8'
  );
  console.log('Report:', reportPath);
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
