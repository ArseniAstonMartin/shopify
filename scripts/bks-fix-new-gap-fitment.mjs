/**
 * Fix fitment tables + EasySearch tags for new gap keys (Genesis, Alfa Romeo).
 * Strip fitment from tool/equipment gap products (no YMM).
 *   node scripts/bks-fix-new-gap-fitment.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { STORE } from './bks-shopify-rest.mjs';
import {
  parseSpecsFromHtml,
  buildMainlandDescription,
  fitmentRowsFromCsv,
} from './bks-mainland-content.mjs';
import { SKIP_YMM } from './bks-fix-all-gap-ymm.mjs';
import { ymmRow, rowKey, parseExistingCsv } from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';

const NEW_GAP_HANDLES = [
  'gap-genesis-2024-oem-smart-remote-key-7-buttons-433mhz-95440t1ab0-2526',
  'gap-genesis-g70-oem-8button-tq8fob4f35-95440ar010-2414',
  'gap-new-genesis-g70-tq8fob4f35-oem1429',
  'gap-genesis-g70-6button-tq8fob4f36-95440g9630-oem1978',
  'gap-2008-2016-alfa-romeo-mito-3-button-flip-key-delphi-rfk-alf-dlp',
  'gap-alfa-romeo-giulia-5-button-kr5alfa434',
  'gap-alfa-romeo-giulia-5button-remote-kr5alfa434-aftermarket-bks2262',
  'gap-genesis-gv70-2022-8-buttons-smart-key-tq8fob4f35-95440ar011-oem2095',
  'gap-genesis-g90-2022-2024-7button-smart-key-95440-t4120ph3-oem2178',
  'gap-2019-2021-genesis-g70-g90-4-button-smart-key-pn-95440-g9000-tq8-fob-4f16-oem',
];

const MANUAL_FITMENT = {
  'gap-genesis-2024-oem-smart-remote-key-7-buttons-433mhz-95440t1ab0-2526': [
    { make: 'Genesis', model: 'GV80', years: [2024, 2025, 2026] },
  ],
  'gap-genesis-g70-oem-8button-tq8fob4f35-95440ar010-2414': [
    { make: 'Genesis', model: 'G70', years: [2020, 2021, 2022, 2023, 2024, 2025] },
  ],
  'gap-new-genesis-g70-tq8fob4f35-oem1429': [
    { make: 'Genesis', model: 'G70', years: [2020, 2021, 2022, 2023, 2024, 2025] },
  ],
  'gap-genesis-g70-6button-tq8fob4f36-95440g9630-oem1978': [
    { make: 'Genesis', model: 'G70', years: [2021, 2022] },
  ],
  'gap-2008-2016-alfa-romeo-mito-3-button-flip-key-delphi-rfk-alf-dlp': [
    { make: 'Alfa Romeo', model: 'Mito', years: [2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016] },
  ],
  'gap-alfa-romeo-giulia-5-button-kr5alfa434': [
    { make: 'Alfa Romeo', model: 'Giulia', years: [2017, 2018, 2019, 2020, 2021, 2022] },
    { make: 'Alfa Romeo', model: 'Stelvio', years: [2017, 2018, 2019, 2020, 2021, 2022] },
  ],
  'gap-alfa-romeo-giulia-5button-remote-kr5alfa434-aftermarket-bks2262': [
    { make: 'Alfa Romeo', model: 'Giulia', years: [2023, 2024] },
  ],
  'gap-genesis-gv70-2022-8-buttons-smart-key-tq8fob4f35-95440ar011-oem2095': [
    { make: 'Genesis', model: 'GV70', years: [2022, 2023, 2024, 2025] },
  ],
  'gap-genesis-g90-2022-2024-7button-smart-key-95440-t4120ph3-oem2178': [
    { make: 'Genesis', model: 'G90', years: [2022, 2023, 2024, 2025] },
  ],
  'gap-2019-2021-genesis-g70-g90-4-button-smart-key-pn-95440-g9000-tq8-fob-4f16-oem': [
    { make: 'Genesis', model: 'G90', years: [2019, 2020, 2021] },
  ],
};

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `fg-${id}.graphql`);
  const vPath = path.join(TMP, `fg-${id}.json`);
  fs.writeFileSync(qPath, query.trim());
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} --allow-mutations --json`,
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  );
  try {
    fs.unlinkSync(qPath);
    if (fs.existsSync(vPath)) fs.unlinkSync(vPath);
  } catch (_) {}
  const payload = JSON.parse(out);
  if (payload.errors?.length) throw new Error(JSON.stringify(payload.errors));
  return payload.data ?? payload;
}

function fitmentFromManual(handle) {
  const specs = MANUAL_FITMENT[handle];
  if (!specs) return [];
  return specs.flatMap((s) => s.years.map((year) => ({ make: s.make, model: s.model, year })));
}

function stripFitmentTable(html) {
  return String(html || '')
    .replace(/<table>[\s\S]*?<\/table>/gi, '')
    .replace(/Note: Verify trim[\s\S]*?<\/p>/gi, '');
}

function rebuildDescription(title, specs, handle, csvText) {
  if (SKIP_YMM.has(handle)) {
    const bare = stripFitmentTable(buildMainlandDescription(title, specs, []));
    return bare;
  }
  let fitment = fitmentRowsFromCsv(csvText, handle);
  if (!fitment.length) fitment = fitmentFromManual(handle);
  return buildMainlandDescription(title, specs, fitment);
}

async function main() {
  const csvText = fs.readFileSync(CSV_PATH, 'utf8');
  const targets = [...NEW_GAP_HANDLES, ...SKIP_YMM];
  let ok = 0;

  for (const handle of targets) {
    try {
      const data = shopifyGql(`{
        productByHandle(handle: "${handle}") {
          id handle title tags descriptionHtml
        }
      }`);
      const p = data.productByHandle;
      if (!p) {
        console.warn('[missing]', handle);
        continue;
      }
      const specs = parseSpecsFromHtml(p.descriptionHtml || '');
      const desc = rebuildDescription(p.title, specs, handle, csvText);
      const tags = (p.tags || []).map((t) => t.trim()).filter(Boolean);
      const nextTags = tags.includes(handle) ? tags.join(', ') : [...tags, handle].join(', ');

      shopifyGql(
        `mutation ($input: ProductInput!) {
          productUpdate(input: $input) { product { handle } userErrors { message } }
        }`,
        { input: { id: p.id, descriptionHtml: desc, tags: nextTags } }
      );
      console.log('[ok]', handle, SKIP_YMM.has(handle) ? '(no fitment table)' : '');
      ok++;
      await new Promise((r) => setTimeout(r, 400));
    } catch (e) {
      console.warn('[fail]', handle, e.message?.slice(0, 100));
    }
  }
  console.log(`Updated ${ok}/${targets.length}`);

  const { header, rows } = parseExistingCsv(csvText);
  let csvAdded = 0;
  for (const handle of NEW_GAP_HANDLES) {
    for (const spec of MANUAL_FITMENT[handle] || []) {
      for (const year of spec.years) {
        rows.set(rowKey(spec.make, spec.model, year), ymmRow(spec.make, spec.model, year, handle));
        csvAdded++;
      }
    }
  }
  fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
  console.log(`CSV synced ${csvAdded} rows for new gap keys`);
  execSync(
    `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" "layout/theme.liquid" "snippets/bks-easysearch-db-fix.liquid" "assets/bks-easysearch-db-override.js" --allow-live --nodelete`,
    { stdio: 'inherit', encoding: 'utf8', timeout: 300000 }
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
