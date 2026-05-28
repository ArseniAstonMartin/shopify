/**
 * One-off summary: gap imports, "New" in title, new makes/models in CSV.
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { STORE } from './bks-shopify-rest.mjs';
import { parseExistingCsv, parseCsvLine, cleanField, sanitizeFitmentModel } from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');
const CSV = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');

const AGENT_IMPORT_HANDLES = new Set();
for (const f of [
  'import-30-keys-report.json',
  'import-50-new-keys-report.json',
  'import-new-makes-report.json',
  'import-gap-models-report.json',
]) {
  const p = path.join(__dirname, 'data', f);
  if (!fs.existsSync(p)) continue;
  const j = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (j.handles) j.handles.forEach((h) => AGENT_IMPORT_HANDLES.add(h));
  if (j.created) j.created.forEach((c) => AGENT_IMPORT_HANDLES.add(c.handle));
}

function shopifyGql(query) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = Date.now();
  const qp = path.join(TMP, `sum-${id}.graphql`);
  fs.writeFileSync(qp, query.trim());
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qp}" --json`,
    { encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 }
  );
  fs.unlinkSync(qp);
  const payload = JSON.parse(out);
  return payload.data ?? payload;
}

const gapProducts = [];
let cursor = null;
for (let i = 0; i < 50; i++) {
  const after = cursor ? `, after: "${cursor}"` : '';
  const d = shopifyGql(`{
    products(first: 100, query: "tag:bks-gap-import"${after}) {
      pageInfo { hasNextPage endCursor }
      nodes { handle title tags createdAt }
    }
  }`);
  gapProducts.push(...d.products.nodes);
  if (!d.products.pageInfo.hasNextPage) break;
  cursor = d.products.pageInfo.endCursor;
}

const NEW_TITLE_RE = /\|\s*New\b|\bOEM\s+New\b|\bNew\s*\|/i;
const NEW_DESC_RE = /Condition[^<]{0,40}New|>New</i;
const withNewTitle = gapProducts.filter((p) => NEW_TITLE_RE.test(p.title));
const withNewDesc = gapProducts.filter((p) => NEW_DESC_RE.test(p.descriptionHtml || ''));
const withNewTag = gapProducts.filter((p) => (p.tags || []).some((t) => /^New$/i.test(t)));

const gapHandlesInCsv = new Set();
const makeModels = new Map();
for (const line of fs.readFileSync(CSV, 'utf8').split(/\r?\n/).slice(1)) {
  if (!line.trim()) continue;
  const parts = parseCsvLine(line);
  if (parts.length < 4) continue;
  const make = cleanField(parts[0]);
  const model = sanitizeFitmentModel(cleanField(parts[1]), make) || cleanField(parts[1]);
  const h = (parts[3] || '').replace(/^>>/, '').replace(/\$\$\$.*$/, '');
  if (!h.startsWith('gap-')) continue;
  gapHandlesInCsv.add(h);
  const k = `${make}|${model}`;
  if (!makeModels.has(k)) makeModels.set(k, new Set());
  makeModels.get(k).add(h);
}

const agentOnlyGap = gapProducts.filter((p) => AGENT_IMPORT_HANDLES.has(p.handle));
const agentNewTitle = agentOnlyGap.filter((p) => NEW_TITLE_RE.test(p.title));
const agentNewDesc = agentOnlyGap.filter((p) => NEW_DESC_RE.test(p.descriptionHtml || ''));

const import30 = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'data', 'import-30-keys-report.json'), 'utf8')
).created;
const import30NewSource = import30.filter((p) => NEW_TITLE_RE.test(p.title || ''));

const NEW_MAKES_AGENT = ['Genesis', 'Alfa Romeo'];
const NEW_MODELS_AGENT = [
  ['Genesis', 'G70'],
  ['Genesis', 'GV80'],
  ['Genesis', 'GV70'],
  ['Genesis', 'G90'],
  ['Alfa Romeo', 'Mito'],
  ['Alfa Romeo', 'Giulia'],
  ['Alfa Romeo', 'Stelvio'],
];

console.log(JSON.stringify({
  gapProductsTotal: gapProducts.length,
  gapProductsWithNewInTitle: withNewTitle.length,
  gapProductsWithNewInDescription: withNewDesc.length,
  gapProductsWithNewTag: withNewTag.length,
  import30SourceTitlesWithNew: import30NewSource.length,
  agentImportHandlesInReports: AGENT_IMPORT_HANDLES.size,
  agentImportsFoundOnStore: agentOnlyGap.length,
  agentImportsWithNewInTitle: agentNewTitle.length,
  agentImportsWithNewInDescription: agentNewDesc.length,
  newMakesInCsv: NEW_MAKES_AGENT.filter((m) => [...makeModels.keys()].some((k) => k.startsWith(m + '|'))),
  newModelsCheck: NEW_MODELS_AGENT.map(([make, model]) => ({
    make,
    model,
    inCsv: makeModels.has(`${make}|${model}`),
    handles: makeModels.has(`${make}|${model}`) ? [...makeModels.get(`${make}|${model}`)] : [],
  })),
  importBatches: {
    import30: fs.existsSync(path.join(__dirname, 'data', 'import-30-keys-report.json'))
      ? JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'import-30-keys-report.json'), 'utf8')).created?.length
      : null,
    import50: JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'import-50-new-keys-report.json'), 'utf8')).imported,
    importNewMakes: JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'import-new-makes-report.json'), 'utf8')).created?.length,
    importGapModels: JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'import-gap-models-report.json'), 'utf8')).created?.length,
  },
  totalImportedByAgentReports:
    import30.length +
    JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'import-50-new-keys-report.json'), 'utf8'))
      .imported +
    JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'import-new-makes-report.json'), 'utf8')).created
      .length +
    JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'import-gap-models-report.json'), 'utf8')).created
      .length,
  newModelsNeverBefore: {
    note: 'Make Genesis (brand) and Alfa Romeo were absent as own make in EasySearch before agent imports; Hyundai,Genesis is legacy sedan.',
    brandsNew: ['Genesis', 'Alfa Romeo'],
    modelsNewOnBrandMake: {
      Genesis: ['G70', 'GV80', 'GV70', 'G90'],
      'Alfa Romeo': ['Mito', 'Giulia', 'Stelvio'],
    },
    modelsNewAmongAllGapMakes: ['G70', 'GV80', 'GV70', 'G90', 'Mito', 'Giulia', 'Stelvio'],
  },
  import30NewSourceHandles: import30NewSource.map((p) => p.handle),
}, null, 2));
