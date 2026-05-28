/**
 * Add mainland ABRITES / AVDI equipment to locksmith-equipment (Hardware nav)
 * by setting the same Shopify product category as existing tools.
 *
 * Usage: node scripts/bks-hardware-equipment-category.mjs
 *        node scripts/bks-hardware-equipment-category.mjs --dry-run
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { STORE } from './bks-shopify-rest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dryRun = process.argv.includes('--dry-run');
const EQUIPMENT_CATEGORY = 'gid://shopify/TaxonomyCategory/vp-1-5-7-6';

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

function isAbritesEquipment(handle, title) {
  const h = String(handle || '').toLowerCase();
  const t = String(title || '').toLowerCase();
  return (
    h.startsWith('gap-abrites') ||
    h.startsWith('gap-avdi') ||
    h.includes('abrites') ||
    t.includes('abrites')
  );
}

function listMainlandEquipment() {
  const all = [];
  let cursor = null;
  for (let i = 0; i < 15; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100, query: "tag:bks-mainland-ship"${after}) {
        pageInfo { hasNextPage endCursor }
        nodes { id handle title tags category { id } }
      }
    }`);
    all.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return all.filter((p) => isAbritesEquipment(p.handle, p.title));
}

const products = listMainlandEquipment();
console.log(`ABRITES/AVDI equipment (mainland): ${products.length}`);

let updated = 0;
let skipped = 0;

for (const p of products) {
  if (p.category?.id === EQUIPMENT_CATEGORY) {
    skipped++;
    console.log('skip (already set)', p.handle);
    continue;
  }
  console.log(dryRun ? '[dry-run] ' : '', p.handle, '→', EQUIPMENT_CATEGORY);
  if (!dryRun) {
    const res = shopifyGql(
      `mutation ($input: ProductInput!) {
        productUpdate(input: $input) {
          product { handle category { id fullName } }
          userErrors { field message }
        }
      }`,
      { input: { id: p.id, category: EQUIPMENT_CATEGORY } }
    );
    const errs = res.productUpdate?.userErrors || [];
    if (errs.length) throw new Error(`${p.handle}: ${JSON.stringify(errs)}`);
    updated++;
  }
}

console.log(`Done. updated=${updated} skipped=${skipped} dryRun=${dryRun}`);
