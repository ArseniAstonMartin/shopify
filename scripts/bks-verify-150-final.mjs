import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const REPORTS = [
  'scripts/data/import-150-recovered-report.json',
  'scripts/data/import-150-continue-report.json',
  'scripts/data/import-150-replacements-report.json',
  'scripts/data/import-150-final-clarity-report.json',
  'scripts/data/import-150-two-final-replacements-report.json',
];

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

const expected = new Set();
for (const file of REPORTS) {
  if (!fs.existsSync(file)) continue;
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const p of json.created || json.recovered || []) {
    if (p.handle && !DELETED.has(p.handle)) expected.add(p.handle);
  }
}

function gql(query) {
  fs.mkdirSync('scripts/.tmp-gql', { recursive: true });
  const file = path.join('scripts/.tmp-gql', `verify-${Date.now()}-${Math.random().toString(36).slice(2)}.graphql`);
  fs.writeFileSync(file, query, 'utf8');
  const out = execSync(`shopify store execute --store s1zifj-t0.myshopify.com --query-file "${file}" --json`, {
    encoding: 'utf8',
    maxBuffer: 30 * 1024 * 1024,
  });
  fs.unlinkSync(file);
  const payload = JSON.parse(out);
  return payload.data ?? payload;
}

const live = new Set();
let cursor = null;
for (let i = 0; i < 80; i++) {
  const after = cursor ? `, after: "${cursor}"` : '';
  const data = gql(`{ products(first: 100, query: "tag:bks-gap-import"${after}) { pageInfo { hasNextPage endCursor } nodes { handle } } }`);
  for (const p of data.products.nodes) live.add(p.handle);
  if (!data.products.pageInfo.hasNextPage) break;
  cursor = data.products.pageInfo.endCursor;
}

const csv = fs.readFileSync('assets/s1zifj-t0_myshopify_com.csv', 'utf8');
const badCurrentCsv = [...expected].filter(
  (h) => csv.includes(h) && /(?:^|-)10-x-|pack|shell|universal|gmagic|silicone-cover/i.test(h)
);

console.log(
  JSON.stringify(
    {
      expectedCleanCurrentBatch: expected.size,
      expectedLive: [...expected].filter((h) => live.has(h)).length,
      missingExpected: [...expected].filter((h) => !live.has(h)),
      deletedStillLive: [...DELETED].filter((h) => live.has(h)),
      badCurrentCsv,
      totalGapProductsLive: live.size,
    },
    null,
    2
  )
);
