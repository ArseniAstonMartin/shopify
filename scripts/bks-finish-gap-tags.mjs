/**
 * Add EasySearch handle tags to bks-gap-import products missing them.
 *   node scripts/bks-finish-gap-tags.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { STORE } from './bks-shopify-rest.mjs';

const TMP = path.join(path.dirname(fileURLToPath(import.meta.url)), '.tmp-gql');

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `t-${id}.graphql`);
  const vPath = path.join(TMP, `t-${id}.json`);
  fs.writeFileSync(qPath, query.trim());
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} --allow-mutations --json`,
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, timeout: 120000 }
  );
  try {
    fs.unlinkSync(qPath);
    if (fs.existsSync(vPath)) fs.unlinkSync(vPath);
  } catch (_) {}
  const payload = JSON.parse(out);
  if (payload.errors?.length) throw new Error(JSON.stringify(payload.errors));
  return payload.data ?? payload;
}

function listGapHandles() {
  const handles = [];
  let cursor = null;
  for (let i = 0; i < 15; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100, query: "tag:bks-gap-import"${after}) {
        pageInfo { hasNextPage endCursor }
        nodes { handle tags }
      }
    }`);
    for (const p of data.products.nodes) {
      const tags = (p.tags || []).map((t) => t.trim());
      if (!tags.includes(p.handle)) handles.push(p.handle);
    }
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return handles;
}

async function main() {
  const pending = listGapHandles();
  console.log(`Tagging ${pending.length} products...`);
  let ok = 0;
  for (const handle of pending) {
    try {
      const data = shopifyGql(`{
        productByHandle(handle: "${handle}") { id handle tags }
      }`);
      const p = data.productByHandle;
      if (!p) continue;
      const tags = (p.tags || []).map((t) => t.trim()).filter(Boolean);
      if (tags.includes(handle)) {
        ok++;
        continue;
      }
      shopifyGql(
        `mutation ($input: ProductInput!) {
          productUpdate(input: $input) { product { handle } userErrors { message } }
        }`,
        { input: { id: p.id, tags: [...tags, handle].join(', ') } }
      );
      ok++;
      await new Promise((r) => setTimeout(r, 450));
    } catch (e) {
      console.warn('[skip]', handle, e.message?.slice(0, 80));
    }
  }
  console.log(`Done: ${ok}/${pending.length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
