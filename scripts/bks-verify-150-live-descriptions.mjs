import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const TMP = 'scripts/.tmp-gql';
const HANDLES = [
  'gap-2018-2020-acura-tlx-ilx-4-button-smart-key-pn-72147-tz3-a21-kr5v2x-driver-1-afte',
  'gap-2004-2011-bmw-3-5-series-3-button-smart-key-kr55wk49127-kr55wk49123-cas3-315-mhz',
  'gap-honda-crv-2015-2016-acj932hk1210a-bks938',
];

function gql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `live-desc-${id}.graphql`);
  const vPath = path.join(TMP, `live-desc-${id}.json`);
  fs.writeFileSync(qPath, query.trim(), 'utf8');
  fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
  const out = execSync(
    `shopify store execute --store s1zifj-t0.myshopify.com --query-file "${qPath}" --variable-file "${vPath}" --json`,
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  );
  fs.unlinkSync(qPath);
  fs.unlinkSync(vPath);
  const payload = JSON.parse(out);
  return payload.data ?? payload;
}

const badRe =
  /\b(?:24Base|Tech|CAS|fifth|first|second|gen|generation|Head|FCC|PN|HYQ|KR5|IYZ|OHT|OUC|WAZ|TQ8|M3N|NYOS|KFOB|NHVWB|4btn|fbs4|V2T)\b|\(|\)|^(?:Acura|Honda|BMW|Jaguar|Jeep|Land Rover|Subaru|Toyota)\s+/i;

const results = [];
for (const handle of HANDLES) {
  const data = gql(
    `query ($handle: String!) {
      productByHandle(handle: $handle) { handle title descriptionHtml }
    }`,
    { handle }
  );
  const product = data.productByHandle;
  if (!product) {
    results.push({ handle, missing: true });
    continue;
  }
  const rows = [...(product.descriptionHtml || '').matchAll(/<tr[^>]*>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<\/tr>/g)].map(
    (m) => ({
      make: m[1].replace(/<[^>]+>/g, ''),
      model: m[2].replace(/<[^>]+>/g, ''),
      years: m[3].replace(/<[^>]+>/g, ''),
    })
  );
  results.push({ handle, rows, badRows: rows.filter((r) => badRe.test(r.model)) });
}

console.log(JSON.stringify(results, null, 2));
if (results.some((r) => r.missing || r.badRows?.length)) process.exitCode = 1;
