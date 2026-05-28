/**
 * Publish bks-mainland-ship products to Online Store (fixes 404).
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { publishProductToOnlineStore } from './bks-shopify-rest.mjs';

const STORE = 's1zifj-t0.myshopify.com';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');

function gql(query) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}`;
  const qPath = path.join(TMP, `q-${id}.graphql`);
  fs.writeFileSync(qPath, query.trim());
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" --json`,
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  );
  fs.unlinkSync(qPath);
  return JSON.parse(out);
}

function listMainlandProducts() {
  const all = [];
  let cursor = null;
  for (let i = 0; i < 10; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = gql(`{
      products(first: 100, query: "tag:bks-mainland-ship"${after}) {
        pageInfo { hasNextPage endCursor }
        nodes { id handle }
      }
    }`);
    all.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return all;
}

const products = listMainlandProducts();
console.log(`Publishing ${products.length} products to Online Store...`);

let ok = 0;
for (const p of products) {
  try {
    await publishProductToOnlineStore(p.id);
    console.log('[published]', p.handle);
    ok++;
    await new Promise((r) => setTimeout(r, 350));
  } catch (e) {
    console.warn('[skip]', p.handle, e.message?.slice(0, 100));
  }
}
console.log(`Done: ${ok}/${products.length} live on storefront.`);
