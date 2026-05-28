/**
 * Add EasySearch filter tags to mainland (gap-*) products only.
 * EasySearch uses /collections/all/{tag} — products must carry that tag.
 *
 * Usage: node scripts/bks-mainland-easysearch-tags.mjs
 *        node scripts/bks-mainland-easysearch-tags.mjs --dry-run
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { STORE } from './bks-shopify-rest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dryRun = process.argv.includes('--dry-run');

function shopifyGql(query, variables) {
  const TMP = path.join(__dirname, '.tmp-gql');
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `q-${id}.graphql`);
  const vPath = path.join(TMP, `v-${id}.json`);
  fs.writeFileSync(qPath, query.trim());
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

function listMainland() {
  const all = [];
  let cursor = null;
  for (let i = 0; i < 15; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100, query: "tag:bks-mainland-ship"${after}) {
        pageInfo { hasNextPage endCursor }
        nodes { id handle tags }
      }
    }`);
    all.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return all;
}

const products = listMainland();
console.log(`Mainland products: ${products.length}`);

let updated = 0;
let skipped = 0;

for (const p of products) {
  const filterTag = p.handle;
  const tags = (p.tags || []).map((t) => t.trim()).filter(Boolean);
  if (tags.includes(filterTag)) {
    skipped++;
    continue;
  }
  const next = [...tags, filterTag].join(', ');
  console.log(dryRun ? '[dry-run] ' : '', p.handle, '→ +tag', filterTag);
  if (!dryRun) {
    shopifyGql(
      `mutation ($input: ProductInput!) {
        productUpdate(input: $input) { product { id handle tags } userErrors { message } }
      }`,
      { input: { id: p.id, tags: next } }
    );
  }
  updated++;
}

console.log(`Done. Tagged: ${updated}, already ok: ${skipped}`);
