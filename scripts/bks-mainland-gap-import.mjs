/**
 * Import competitor catalog gaps as mainland-ship products (0 stock, continue selling).
 *
 * Usage:
 *   node scripts/bks-mainland-gap-import.mjs --dry-run --limit 30
 *   node scripts/bks-mainland-gap-import.mjs --limit 30 --source bestkeysupply
 *
 * Requires: shopify CLI authenticated to s1zifj-t0.myshopify.com
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { publishProductToOnlineStore, updateVariantPriceSku } from './bks-shopify-rest.mjs';
import {
  parseSpecsFromHtml,
  buildMainlandDescription,
  deriveSku,
} from './bks-mainland-content.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.tmp-gql');

const STORE = 's1zifj-t0.myshopify.com';
const TAG_MAINLAND = 'bks-mainland-ship';
const TAG_GAP = 'bks-gap-import';

const SOURCES = {
  bestkeysupply: 'https://bestkeysupply.com/collections/all/products.json',
};

function parseArgs(argv) {
  const args = { dryRun: false, limit: 25, source: 'bestkeysupply' };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--dry-run') args.dryRun = true;
    else if (argv[i] === '--limit') args.limit = Number(argv[++i] || 25);
    else if (argv[i] === '--source') args.source = argv[++i] || 'bestkeysupply';
  }
  return args;
}

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP_DIR, `query-${id}.graphql`);
  const vPath = path.join(TMP_DIR, `vars-${id}.json`);
  fs.writeFileSync(qPath, query.trim(), 'utf8');
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const cmd = `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} --allow-mutations --json`;
  const out = execSync(cmd, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  try {
    fs.unlinkSync(qPath);
    if (fs.existsSync(vPath)) fs.unlinkSync(vPath);
  } catch (_) {}
  const payload = JSON.parse(out);
  if (payload.errors?.length) throw new Error(JSON.stringify(payload.errors));
  return payload.data ?? payload;
}

function stripHtml(html) {
  return (html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeKey(title) {
  const t = (title || '').toLowerCase();
  const fcc = (t.match(/fcc[:\s]*([a-z0-9]+)/i) || [])[1];
  const pn = (t.match(/pn[:\s]*([a-z0-9-]+)/i) || [])[1];
  const nums = (t.match(/\b(19|20)\d{2}(-\d{4})?\b/g) || []).join('-');
  const make = /\b(toyota|honda|nissan|ford|bmw|mercedes|audi|lexus|acura|hyundai|kia|jeep|dodge|chevrolet|gmc|cadillac|volvo|subaru|mazda|mitsubishi|infiniti|porsche|land rover|jaguar)\b/i.exec(t);
  return [fcc, pn, make?.[0], nums].filter(Boolean).join('|');
}

function slugify(s) {
  return (
    'gap-' +
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80)
  );
}

async function fetchCompetitorProducts(baseUrl) {
  const all = [];
  let page = 1;
  while (page <= 40) {
    const url = `${baseUrl}?limit=250&page=${page}`;
    const res = await fetch(url);
    if (!res.ok) break;
    const data = await res.json();
    const batch = data.products || [];
    if (!batch.length) break;
    all.push(...batch);
    if (batch.length < 250) break;
    page++;
  }
  return all;
}

function loadOurKeys() {
  const keys = new Set();
  const titles = [];
  let cursor = null;
  for (let i = 0; i < 20; i++) {
    const after = cursor ? `, after: "${cursor}"` : '';
    const data = shopifyGql(`{
      products(first: 100${after}) {
        pageInfo { hasNextPage endCursor }
        nodes { title handle tags }
      }
    }`);
    for (const p of data.products.nodes) {
      titles.push(p.title);
      keys.add(normalizeKey(p.title));
      if ((p.tags || []).includes(TAG_MAINLAND)) keys.add('__has_mainland__');
    }
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
  }
  return { keys, titles };
}

function buildDescription(p) {
  const specs = parseSpecsFromHtml(p.body_html || '');
  return buildMainlandDescription(p.title.trim(), specs);
}

async function createProduct(p, source, locationId, dryRun) {
  const title = p.title.trim();
  const handle = slugify(p.handle || title);
  const specs = parseSpecsFromHtml(p.body_html || '');
  const desc = buildDescription(p);
  const price = p.variants?.[0]?.price || '0.00';
  const sku = deriveSku(p.variants?.[0]?.sku, specs, handle);
  const img = p.images?.[0]?.src;
  const tags = [TAG_MAINLAND, TAG_GAP, 'Aftermarket'];

  if (dryRun) {
    console.log('[dry-run]', title);
    return { handle, title };
  }

  const createMutation = `mutation ProductCreate($product: ProductCreateInput!, $media: [CreateMediaInput!]) {
    productCreate(product: $product, media: $media) {
      product { id handle title variants(first: 1) { nodes { id inventoryItem { id } } } }
      userErrors { field message }
    }
  }`;

  const createVars = {
    product: {
      title,
      handle,
      descriptionHtml: desc,
      tags,
      status: 'ACTIVE',
    },
    media: img ? [{ originalSource: img, mediaContentType: 'IMAGE' }] : null,
  };

  const created = shopifyGql(createMutation, createVars);
  const createErrs = created.productCreate?.userErrors || [];
  if (createErrs.length) throw new Error(`${title}: ${JSON.stringify(createErrs)}`);

  const product = created.productCreate.product;
  const variant = product.variants.nodes[0];
  if (!variant?.id) throw new Error(`${title}: no variant returned`);

  const updateMutation = `mutation VariantBulk($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
    productVariantsBulkUpdate(productId: $productId, variants: $variants) {
      productVariants { id }
      userErrors { field message }
    }
  }`;

  const updated = shopifyGql(updateMutation, {
    productId: product.id,
    variants: [{ id: variant.id, price, inventoryPolicy: 'CONTINUE' }],
  });
  const updErrs = updated.productVariantsBulkUpdate?.userErrors || [];
  if (updErrs.length) throw new Error(`${title}: ${JSON.stringify(updErrs)}`);

  try {
    await updateVariantPriceSku(variant.id, { price, sku });
  } catch (e) {
    console.warn('[sku-rest-skip]', product.handle, e.message?.slice(0, 80));
  }

  if (sku && variant.inventoryItem?.id) {
    try {
      const skuMutation = `mutation Sku($id: ID!, $input: InventoryItemInput!) {
        inventoryItemUpdate(id: $id, input: $input) {
          inventoryItem { id sku }
          userErrors { message }
        }
      }`;
      shopifyGql(skuMutation, { id: variant.inventoryItem.id, input: { sku } });
    } catch (e) {
      console.warn('[sku-skip]', title, e.message?.slice(0, 80) || e);
    }
  }

  if (locationId && variant.inventoryItem?.id) {
    try {
      const invMutation = `mutation InvSet($input: InventorySetQuantitiesInput!) {
        inventorySetQuantities(input: $input) {
          userErrors { field message }
        }
      }`;
      shopifyGql(invMutation, {
        input: {
          name: 'available',
          reason: 'correction',
          ignoreCompareQuantity: true,
          quantities: [
            { inventoryItemId: variant.inventoryItem.id, locationId, quantity: 0 },
          ],
        },
      });
    } catch (e) {
      console.warn('[inv-skip]', product.handle);
    }
  }

  try {
    await publishProductToOnlineStore(product.id);
    console.log('[published]', product.handle);
  } catch (e) {
    console.warn('[publish-skip]', product.handle, e.message?.slice(0, 100));
  }

  console.log('[created]', product.handle);
  return product;
}

async function main() {
  const args = parseArgs(process.argv);
  const baseUrl = SOURCES[args.source];
  if (!baseUrl) throw new Error(`Unknown source: ${args.source}`);

  console.log('Loading our catalog...');
  const ours = loadOurKeys();

  console.log(`Fetching ${args.source}...`);
  const competitor = await fetchCompetitorProducts(baseUrl);
  console.log(`Competitor products fetched: ${competitor.length}`);

  const gaps = [];
  for (const p of competitor) {
    const key = normalizeKey(p.title);
    if (!key || key.length < 3) continue;
    if (ours.keys.has(key)) continue;
    const titleLow = p.title.toLowerCase();
    if (titleLow.includes('discontinued') && !titleLow.includes('fcc')) continue;
    gaps.push(p);
  }

  console.log(`Gap candidates: ${gaps.length}`);
  const batch = gaps.slice(0, args.limit);

  if (!batch.length) {
    console.log('No gaps to import.');
    return;
  }

  let locationId = null;
  if (!args.dryRun) {
    try {
      const loc = shopifyGql('{ locations(first: 1) { nodes { id } } }');
      locationId = loc.locations.nodes[0]?.id;
    } catch (e) {
      console.warn('No locations scope — creating with CONTINUE policy only.');
    }
  }

  let ok = 0;
  for (const p of batch) {
    try {
      await createProduct(p, args.source, locationId, args.dryRun);
      ours.keys.add(normalizeKey(p.title));
      ok++;
      if (!args.dryRun) await new Promise((r) => setTimeout(r, 400));
    } catch (e) {
      console.error('[skip]', p.title, e.message);
    }
  }

  console.log(`Done. ${ok}/${batch.length} ${args.dryRun ? 'previewed' : 'created'}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
