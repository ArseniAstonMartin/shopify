/**
 * Remove bad products from the 150-key import and purge bad YMM rows for imported handles.
 *
 *   node scripts/bks-clean-150-import.mjs --dry-run
 *   node scripts/bks-clean-150-import.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { STORE } from './bks-shopify-rest.mjs';
import { parseCsvLine, cleanField, ymmRow } from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const dryRun = process.argv.includes('--dry-run');

const BAD_HANDLES = new Set([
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

const BAD_MODEL_RE =
  /&amp|Head$|IYZ|IYDZ|NT\d|LX8|OSLOKA|YG0|YGO|HUFGM|HYQ|KR55|CWT|M3N|NBG|OHT|OUC|WAZ|SY5|TQ8|FCC|Most Models|without|only|\bNon\b|New Model|\*\*\*|F-Series 150|F-Series 250|F-Series 450|F-Series 650|3 - Series|CAS/i;

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `cl-${id}.graphql`);
  const vPath = path.join(TMP, `cl-${id}.json`);
  fs.writeFileSync(qPath, query.trim(), 'utf8');
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} --allow-mutations --json`,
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

function getProductId(handle) {
  const data = shopifyGql(
    `query ($handle: String!) { productByHandle(handle: $handle) { id handle } }`,
    { handle }
  );
  return data.productByHandle?.id || null;
}

function deleteProduct(handle) {
  const id = getProductId(handle);
  if (!id) return 'missing';
  if (dryRun) return 'would-delete';
  const data = shopifyGql(
    `mutation ($id: ID!) {
      productDelete(input: { id: $id }) { deletedProductId userErrors { field message } }
    }`,
    { id }
  );
  const errs = data.productDelete?.userErrors || [];
  if (errs.length) throw new Error(`${handle}: ${JSON.stringify(errs)}`);
  return 'deleted';
}

function handleFromTail(tail) {
  return String(tail || '').replace(/^>>/, '').replace(/\$\$\$.*$/, '');
}

function cleanCsv() {
  const lines = fs.readFileSync(CSV_PATH, 'utf8').split(/\r?\n/).filter(Boolean);
  const header = lines[0];
  const out = [header];
  let removed = 0;
  let normalized = 0;

  for (const line of lines.slice(1)) {
    const parts = parseCsvLine(line);
    if (parts.length < 4) {
      out.push(line);
      continue;
    }
    let make = cleanField(parts[0]);
    let model = cleanField(parts[1]);
    const year = cleanField(parts[2]);
    const tail = parts.slice(3).join(',');
    const handle = handleFromTail(tail);

    if (BAD_HANDLES.has(handle) || BAD_MODEL_RE.test(model)) {
      removed++;
      continue;
    }

    if (make === 'Landrover') {
      make = 'Land Rover';
      normalized++;
    }
    if (model === 'Town &amp') {
      model = 'Town & Country';
      normalized++;
    }
    if (/^fr$/i.test(model) || /^Scion FR-S$/i.test(model)) {
      model = 'FR-S';
      normalized++;
    }

    out.push(ymmRow(make, model, year, handle));
  }

  if (!dryRun) fs.writeFileSync(CSV_PATH, out.join('\n') + '\n', 'utf8');
  return { removed, normalized, rows: out.length - 1 };
}

const deleted = [];
for (const handle of BAD_HANDLES) {
  deleted.push({ handle, status: deleteProduct(handle) });
}
const csv = cleanCsv();
console.log(JSON.stringify({ deleted, csv }, null, 2));
