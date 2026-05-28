/**
 * Export table of all bks-gap-import products: ID specs + price.
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseSpecsFromHtml, parseTitleMetadata } from './bks-mainland-content.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE = 's1zifj-t0.myshopify.com';
const TMP = path.join(__dirname, '.tmp-gql');

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}`;
  const qPath = path.join(TMP, `exp-${id}.graphql`);
  const vPath = path.join(TMP, `exp-${id}.json`);
  fs.writeFileSync(qPath, query.trim(), 'utf8');
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} --json`,
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  );
  try {
    fs.unlinkSync(qPath);
    if (fs.existsSync(vPath)) fs.unlinkSync(vPath);
  } catch (_) {}
  return JSON.parse(out).data ?? JSON.parse(out);
}

function listProducts() {
  const all = [];
  let cursor = null;
  for (let i = 0; i < 10; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100, query: "tag:bks-gap-import"${after}) {
        pageInfo { hasNextPage endCursor }
        nodes {
          handle
          title
          descriptionHtml
          variants(first: 1) {
            nodes { price compareAtPrice sku }
          }
        }
      }
    }`);
    all.push(...data.products.nodes);
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return all;
}

function idBlock(title, specs, meta, sku) {
  const parts = [];
  parts.push(title.trim());
  if (meta.fcc || specs['FCC ID'] || specs.FCC) parts.push(`FCC: ${meta.fcc || specs['FCC ID'] || specs.FCC}`);
  if (specs.IC) parts.push(`IC: ${specs.IC}`);
  const pn = meta.pn || specs['Part Number'] || specs.PN || '';
  if (pn) parts.push(`PN: ${pn}`);
  if (meta.keyType) parts.push(meta.keyType);
  if (meta.buttons || specs.Buttons) parts.push(meta.buttons || specs.Buttons);
  if (meta.frequency || specs.Frequency) parts.push(meta.frequency || specs.Frequency);
  if (meta.chip || specs.Chip) parts.push(`Chip: ${meta.chip || specs.Chip}`);
  if (specs['Emergency Key'] || specs['Emergency Blade']) {
    parts.push(`Emergency: ${specs['Emergency Key'] || specs['Emergency Blade']}`);
  }
  if (sku) parts.push(`SKU: ${sku}`);
  return parts.join(' | ');
}

const products = listProducts().sort((a, b) => a.title.localeCompare(b.title));

const rows = products.map((p) => {
  const v = p.variants?.nodes?.[0] || {};
  const meta = parseTitleMetadata(p.title);
  const specs = parseSpecsFromHtml(p.descriptionHtml || '');
  const price = v.price ? `$${Number(v.price).toFixed(2)}` : '—';
  return {
    handle: p.handle,
    id: idBlock(p.title, specs, meta, v.sku),
    price,
  };
});

const outPath = path.join(__dirname, 'data', 'gap-55-products-table.md');
const lines = [
  '# New mainland products (55)',
  '',
  '| Key / FCC / ID specs | Price |',
  '|---|---|',
  ...rows.map((r) => `| ${r.id.replace(/\|/g, '\\|').replace(/\n/g, ' ')} | ${r.price} |`),
  '',
];

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, lines.join('\n'), 'utf8');

// CSV for Excel
const csvPath = path.join(__dirname, 'data', 'gap-55-products-table.csv');
const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
fs.writeFileSync(
  csvPath,
  ['Key / FCC / ID specs,Price,Handle', ...rows.map((r) => `${esc(r.id)},${esc(r.price)},${esc(r.handle)}`)].join('\n'),
  'utf8'
);

console.log(JSON.stringify({ count: rows.length, md: outPath, csv: csvPath }, null, 2));
