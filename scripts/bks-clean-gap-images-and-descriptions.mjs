/**
 * Targeted cleanup for newly imported gap products:
 * - delete bks-gap-import products with no real media image
 * - remove their EasySearch CSV rows
 * - regenerate descriptionHtml for the remaining new products using the house prompt
 *
 * Dry run:
 *   node scripts/bks-clean-gap-images-and-descriptions.mjs --dry-run
 * Apply:
 *   node scripts/bks-clean-gap-images-and-descriptions.mjs --apply
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildMainlandDescription,
  fitmentRowsFromCsv,
  parseSpecsFromHtml,
} from './bks-mainland-content.mjs';
import { parseYmmForGapProduct } from './bks-mainland-ymm.mjs';
import { STORE } from './bks-shopify-rest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const REPORT_PATH = path.join(__dirname, 'data', 'gap-image-description-cleanup-report.json');
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';
const APPLY = process.argv.includes('--apply');
const DRY_RUN = !APPLY;

function shopifyGql(query, variables, allowMutations = false) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `img-desc-${id}.graphql`);
  const vPath = path.join(TMP, `img-desc-${id}.json`);
  fs.writeFileSync(qPath, query.trim(), 'utf8');
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const mut = allowMutations ? '--allow-mutations' : '';
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} ${mut} --json`,
    { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024 }
  );
  try {
    fs.unlinkSync(qPath);
    if (fs.existsSync(vPath)) fs.unlinkSync(vPath);
  } catch (_) {}
  const payload = JSON.parse(out);
  if (payload.errors?.length) throw new Error(JSON.stringify(payload.errors));
  return payload.data ?? payload;
}

function listGapProducts() {
  const products = [];
  let cursor = null;
  for (let i = 0; i < 20; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100, query: "tag:bks-gap-import"${after}) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          handle
          title
          descriptionHtml
          media(first: 10) {
            nodes {
              preview { image { url } }
            }
          }
        }
      }
    }`);
    products.push(...(data.products?.nodes || []));
    if (!data.products?.pageInfo?.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return products;
}

function imageUrls(product) {
  return (product.media?.nodes || [])
    .map((node) => node.preview?.image?.url || '')
    .filter(Boolean);
}

function hasRealImage(product) {
  const urls = imageUrls(product);
  if (!urls.length) return false;
  return urls.some((url) => !/no[-_ ]?image|placeholder|coming[-_ ]?soon/i.test(url));
}

function handleFromCsvLine(line) {
  return String(line || '').match(/>>(.*?)\$\$\$/)?.[1] || '';
}

function removeCsvRows(handles) {
  const lines = fs.readFileSync(CSV_PATH, 'utf8').split(/\r?\n/).filter(Boolean);
  const out = [];
  let removed = 0;
  for (const line of lines) {
    const handle = handleFromCsvLine(line);
    if (handle && handles.has(handle)) {
      removed++;
      continue;
    }
    out.push(line);
  }
  if (APPLY) fs.writeFileSync(CSV_PATH, out.join('\n') + '\n', 'utf8');
  return removed;
}

function deleteProduct(product) {
  const data = shopifyGql(
    `mutation ($id: ID!) {
      productDelete(input: { id: $id }) {
        deletedProductId
        userErrors { field message }
      }
    }`,
    { id: product.id },
    true
  );
  const errs = data.productDelete?.userErrors || [];
  if (errs.length) throw new Error(`${product.handle}: ${JSON.stringify(errs)}`);
  return data.productDelete?.deletedProductId || null;
}

function validateDescription(desc) {
  const pCount = (desc.match(/<p>/g) || []).length;
  const ulCount = (desc.match(/<ul>/g) || []).length;
  const tableCount = (desc.match(/<table>/g) || []).length;
  const spanCount = (desc.match(/<span>/g) || []).length;
  const opening = desc.match(/<p>([\s\S]*?)<\/p>/)?.[1] || '';
  const openingWords = opening.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
  const storeCopy = /\b(bestkeyshop|this listing|our catalog|our store)\b/i.test(desc);
  return {
    pCount,
    ulCount,
    tableCount,
    spanCount,
    openingWords,
    ok:
      pCount >= 1 &&
      pCount <= 2 &&
      ulCount <= 1 &&
      spanCount === 0 &&
      openingWords >= 50 &&
      openingWords <= 85 &&
      !storeCopy,
    storeCopy,
  };
}

function cleanFitmentRows(rows) {
  const out = new Map();
  for (const row of rows) {
    const make = String(row.make || '').trim();
    const model = String(row.model || '').trim();
    const year = Number(row.year);
    if (!make || !model || !year) continue;
    if (
      /\b(PN|FCC|HYQ|KR5|M3N|OHT|OUC|WAZ|TQ8|KPU|CWT|NBG|IYZ|NYOS|KFOB|BAB|ACJ|YGO|BKS|OEM|REMOTE|KEY|BUTTON|CHIP|HEAD)\b/i.test(
        model
      )
    ) {
      continue;
    }
    if (/^[A-Z0-9-]{6,}$/i.test(model)) continue;
    out.set(`${make}|${model}|${year}`, { make, model, year });
  }
  return [...out.values()];
}

function updateDescription(product, desc) {
  const data = shopifyGql(
    `mutation ($input: ProductInput!) {
      productUpdate(input: $input) {
        product { id handle }
        userErrors { field message }
      }
    }`,
    { input: { id: product.id, descriptionHtml: desc } },
    true
  );
  const errs = data.productUpdate?.userErrors || [];
  if (errs.length) throw new Error(`${product.handle}: ${JSON.stringify(errs)}`);
}

const products = listGapProducts();
const noImage = products.filter((product) => !hasRealImage(product));
const noImageHandles = new Set(noImage.map((product) => product.handle));
const csvRemoved = removeCsvRows(noImageHandles);
const csvText = fs.readFileSync(CSV_PATH, 'utf8');
const remaining = products.filter((product) => !noImageHandles.has(product.handle));

const preview = [];
let updated = 0;
let failed = 0;
for (const product of remaining) {
  const specs = parseSpecsFromHtml(product.descriptionHtml || '');
  const fitment = fitmentRowsFromCsv(csvText, product.handle);
  if (!fitment.length) {
    fitment.push(...parseYmmForGapProduct(product.title, product.descriptionHtml || '', product.handle));
  }
  const cleanFitment = cleanFitmentRows(fitment);
  const desc = buildMainlandDescription(product.title, specs, cleanFitment);
  const validation = validateDescription(desc);
  if (preview.length < 12) {
    preview.push({
      handle: product.handle,
      fitmentRows: cleanFitment.length,
      validation,
      intro: desc.match(/<p>(.*?)<\/p>/)?.[1] || '',
    });
  }
  if (DRY_RUN) continue;
  try {
    updateDescription(product, desc);
    updated++;
    if (updated % 25 === 0) console.log(`[updated] ${updated}/${remaining.length}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  } catch (e) {
    failed++;
    console.warn('[desc-fail]', product.handle, e.message?.slice(0, 160));
  }
}

const deleted = [];
if (APPLY) {
  for (const product of noImage) {
    try {
      deleted.push({ handle: product.handle, status: deleteProduct(product) ? 'deleted' : 'unknown' });
      await new Promise((resolve) => setTimeout(resolve, 250));
    } catch (e) {
      deleted.push({ handle: product.handle, status: 'failed', error: e.message?.slice(0, 160) });
    }
  }
  if (noImage.length) {
    execSync(
      `shopify theme push --store ${STORE} --theme ${THEME_ID} --only "assets/s1zifj-t0_myshopify_com.csv" --only "snippets/bks-easysearch-db-fix.liquid" --allow-live --nodelete`,
      { stdio: 'inherit', encoding: 'utf8', timeout: 300000 }
    );
  }
}

const report = {
  dryRun: DRY_RUN,
  totalGapProducts: products.length,
  noImage: noImage.map((product) => ({
    handle: product.handle,
    title: product.title,
    imageUrls: imageUrls(product),
  })),
  csvRemoved,
  descriptionsTargeted: remaining.length,
  descriptionsUpdated: updated,
  descriptionsFailed: failed,
  deleted,
  preview,
};

if (APPLY) fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report, null, 2));
