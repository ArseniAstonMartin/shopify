import fs from 'fs';
import { cleanField, parseCsvLine } from './bks-mainland-ymm.mjs';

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

const handles = new Set();
for (const file of REPORTS) {
  if (!fs.existsSync(file)) continue;
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const p of json.created || json.recovered || []) {
    if (p.handle && !DELETED.has(p.handle)) handles.add(p.handle);
  }
}

const badPatterns = [
  /\b(?:19|20)\d{2}\b/,
  /\b(?:base|tech|touring|premium|limited|platinum|driver|sedan|coupe|hatchback)\b/i,
  /\b(?:CAS|fifth|first|second|gen|generation)\b/i,
  /\b(?:Head|FCC|PN|HYQ|KR5|IYZ|OHT|OUC|WAZ|TQ8|M3N|NYOS|KFOB|NHVWB|4btn|fbs4|V2T)\b/i,
  /^(?:Acura|Honda|BMW|Jaguar|Jeep|Land Rover|Subaru|Toyota)\s+/i,
  /\(|\)/,
];

const badRows = [];
const modelsByMake = new Map();
for (const line of fs.readFileSync('assets/s1zifj-t0_myshopify_com.csv', 'utf8').split(/\r?\n/).slice(1)) {
  if (!line) continue;
  const parts = parseCsvLine(line);
  const handle = String(parts.slice(3).join(',')).match(/>>(.*?)\$\$\$/)?.[1] || '';
  if (!handles.has(handle)) continue;
  const make = cleanField(parts[0]);
  const model = cleanField(parts[1]);
  const year = Number(cleanField(parts[2]));
  if (!modelsByMake.has(make)) modelsByMake.set(make, new Set());
  modelsByMake.get(make).add(model);
  if (badPatterns.some((re) => re.test(model))) badRows.push({ make, model, year, handle });
}

const summary = {};
for (const [make, models] of [...modelsByMake.entries()].sort()) {
  summary[make] = [...models].sort();
}

console.log(
  JSON.stringify(
    {
      handles: handles.size,
      makes: Object.keys(summary).length,
      badRows,
      examples: {
        Acura: summary.Acura || [],
        Honda: summary.Honda || [],
        BMW: summary.BMW || [],
      },
    },
    null,
    2
  )
);

if (badRows.length) process.exitCode = 1;
