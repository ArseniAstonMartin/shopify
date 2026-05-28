/**
 * Fix YMM rows for the 30-key import batch — standard Make / Model / Year only.
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ymmRow, rowKey, parseExistingCsv } from './bks-mainland-ymm.mjs';
import { STORE } from './bks-shopify-rest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';

export const FITMENT_30 = {
  'gap-acdelco-gmc-4button-22859403-m3n32337100-new-1859': [
    { make: 'GMC', model: 'Canyon', years: [2015, 2016, 2017, 2018, 2019, 2020] },
    { make: 'GMC', model: 'Sierra 1500', years: [2014, 2015, 2016, 2017, 2018, 2019, 2020] },
  ],
  'gap-acura-2014-2020-kr5v1x-bks770': [{ make: 'Acura', model: 'MDX', years: [2014, 2015, 2016, 2017, 2018, 2019, 2020] }],
  'gap-honda-acura-mlbhlik1t-246bks': [
    { make: 'Acura', model: 'TL', years: [2009, 2010, 2011, 2012, 2013, 2014] },
    { make: 'Honda', model: 'Accord', years: [2008, 2009, 2010, 2011, 2012, 2013, 2014] },
  ],
  'gap-acura-ilx-tlx-4button-smartkey-kr5v2x-bks1958': [
    { make: 'Acura', model: 'ILX', years: [2018, 2019, 2020] },
    { make: 'Acura', model: 'TLX', years: [2018, 2019, 2020] },
  ],
  'gap-acura-integra-2023-2025-4button-proximity-smart-key-kr5tp2-721473s5a21-d': [
    { make: 'Acura', model: 'Integra', years: [2023, 2024, 2025, 2026] },
  ],
  'gap-acura-integra-oem-5button-kr5tp721473s5x01-driver1-2406': [
    { make: 'Acura', model: 'Integra', years: [2023, 2024, 2025, 2026] },
  ],
  'gap-acura-mdx-2007-2013-4-button-remote-head-key-n5f-0602a1a-35111stx326-oem': [
    { make: 'Acura', model: 'MDX', years: [2007, 2008, 2009, 2010, 2011, 2012, 2013] },
  ],
  'gap-acura-mdx-oem-4button-kr5tp2-72147tyaa11-driver1-2404': [
    { make: 'Acura', model: 'MDX', years: [2022, 2023, 2024, 2025, 2026] },
  ],
  'gap-acura-mdx-type-s-2022-2024-oem-5-button-smart-key-kr5btp-72147-tyb-c21-o': [
    { make: 'Acura', model: 'MDX', years: [2022, 2023, 2024, 2025, 2026] },
  ],
  'gap-acura-nsx-4button-kr5v2x-72147t6na01-oem1802': [{ make: 'Acura', model: 'NSX', years: [2017, 2018, 2019, 2020, 2021] }],
  'gap-acura-nsx-3button-keyless-entry-remote-oucg8d387ha-aftermarket-2929': [
    { make: 'Acura', model: 'NSX', years: [2003, 2004, 2005] },
  ],
  'gap-acura-rdx-4button-kr5434760-531bks': [{ make: 'Acura', model: 'RDX', years: [2013, 2014, 2015] }],
  'gap-acura-rdx-2022-2025-4button-smart-key-kr5tp2-72147tjba31-driver2-oem2754': [
    { make: 'Acura', model: 'RDX', years: [2022, 2023, 2024, 2025] },
  ],
  'gap-acura-kr5v1x-bks760': [
    { make: 'Acura', model: 'RLX', years: [2015, 2016, 2017, 2018, 2019] },
    { make: 'Acura', model: 'ILX', years: [2015, 2016, 2017, 2018, 2019] },
    { make: 'Acura', model: 'TLX', years: [2015, 2016, 2017, 2018, 2019] },
  ],
  'gap-acura-tl-4button-smartkey-m3n5wy8145-bks532': [{ make: 'Acura', model: 'TL', years: [2009, 2010, 2011, 2012, 2013, 2014] }],
  'gap-10-x-2004-2006-kia-sorento-4-button-keyless-entry-remote-pn-95430-3e420': [
    { make: 'Kia', model: 'Sorento', years: [2004, 2005, 2006] },
  ],
  'gap-1999-2008-toyota-3-button-keyless-entry-remote-pn-5931640-gq43vt14t-stra': [
    { make: 'Toyota', model: '4Runner', years: [1999, 2000, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008] },
    { make: 'Toyota', model: 'Sequoia', years: [1999, 2000, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008] },
  ],
  'gap-2004-2007-nissan-sentra-4-button-keyless-entry-remote-pn-28268-6z700-cwt': [
    { make: 'Nissan', model: 'Sentra', years: [2004, 2005, 2006, 2007] },
  ],
  'gap-2006-2013-honda-accord-crv-4-button-remote-head-key-pn-35118-ta0-a04-mlb': [
    { make: 'Honda', model: 'Accord', years: [2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013] },
    { make: 'Honda', model: 'CR-V', years: [2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013] },
  ],
  'gap-2010-2015-mazda-3-3-button-smart-key-pn-ehy5-67-5rya-wazx1t763ske11a04-o': [
    { make: 'Mazda', model: '3', years: [2010, 2011, 2012, 2013, 2014, 2015] },
    { make: 'Mazda', model: 'CX-7', years: [2010, 2011, 2012, 2013, 2014, 2015] },
    { make: 'Mazda', model: 'CX-9', years: [2010, 2011, 2012, 2013, 2014, 2015] },
  ],
  'gap-2013-2015-nissan-pathfinder-4-button-smart-key': [
    { make: 'Nissan', model: 'Pathfinder', years: [2013, 2014, 2015] },
  ],
  'gap-2014-2015-acura-mdx-5-button-smart-key-pn-72147-tz6-a51-kr537924100-oem': [
    { make: 'Acura', model: 'MDX', years: [2014, 2015] },
  ],
  'gap-2014-2019-kia-soul-4-button-flip-key-gen-1-ps-pn-95430-b2101-osloka-875t': [
    { make: 'Kia', model: 'Soul', years: [2014, 2015, 2016, 2017, 2018, 2019] },
  ],
  'gap-2016-2020-kia-optima-4-button-smart-key-pn-95440-d4000-sy5jffge04-afterm': [
    { make: 'Kia', model: 'Optima', years: [2016, 2017, 2018, 2019, 2020] },
  ],
  'gap-2017-2020-toyota-yaris-ia-4-button-smart-key-pn-89904-wb001-wazske13d01': [
    { make: 'Toyota', model: 'Yaris iA', years: [2017, 2018, 2019, 2020] },
  ],
  'gap-2019-2020-nissan-4-button-smart-key-pn-285e3-9uf5b-s180144904-kr5txn7-rs': [
    { make: 'Nissan', model: 'Altima', years: [2019, 2020] },
    { make: 'Nissan', model: 'Sentra', years: [2019, 2020] },
  ],
  'gap-2019-2020-nissan-altima-sentra-5-button-smart-key-pn-285e3-6ca6a-kr5txn4': [
    { make: 'Nissan', model: 'Altima', years: [2019, 2020] },
    { make: 'Nissan', model: 'Sentra', years: [2019, 2020] },
  ],
  'gap-2019-2020-nissan-maxima-5-button-smart-key-pn-285e3-9dj3b-kr5txn7-oem': [
    { make: 'Nissan', model: 'Maxima', years: [2019, 2020] },
  ],
  'gap-2021-nissan-rogue-4-button-smart-key-pn-285e3-6ta5b-kr5txn3-oem-refurb': [
    { make: 'Nissan', model: 'Rogue', years: [2021] },
  ],
  'gap-2007-2018-jaguar-land-rover-5-button-smart-key-hw06-smart-key-for-jlr-lo': [
    { make: 'Jaguar', model: 'XF', years: [2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018] },
    { make: 'Land Rover', model: 'Range Rover', years: [2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018] },
  ],
};

function linkHandle(line) {
  const m = line.match(/>>(gap-[^$]+)/);
  return m ? m[1] : null;
}

function applyFitment30ToCsv() {
  const { header, rows } = parseExistingCsv(fs.readFileSync(CSV_PATH, 'utf8'));
  let removed = 0;

  for (const [key, line] of [...rows.entries()]) {
    const h = linkHandle(line);
    if (h && FITMENT_30[h]) {
      rows.delete(key);
      removed++;
    }
  }

  let added = 0;
  for (const [handle, specs] of Object.entries(FITMENT_30)) {
    for (const spec of specs) {
      for (const year of spec.years) {
        rows.set(rowKey(spec.make, spec.model, year), ymmRow(spec.make, spec.model, year, handle));
        added++;
      }
    }
  }

  fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
  console.log(`Purged ${removed} old rows, wrote ${added} standard YMM keys for 30 products`);

  execSync(
    `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --allow-live --nodelete`,
    { stdio: 'inherit', encoding: 'utf8' }
  );
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) applyFitment30ToCsv();
