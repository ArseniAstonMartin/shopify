/**
 * Recover CSV rows for products created by an interrupted 150-key import.
 *
 *   node scripts/bks-recover-150-csv.mjs --dry-run
 *   node scripts/bks-recover-150-csv.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { STORE } from './bks-shopify-rest.mjs';
import {
  cleanField,
  consolidateFitmentEntries,
  isValidModel,
  parseExistingCsv,
  rowKey,
  sanitizeFitmentModel,
  ymmRow,
} from './bks-mainland-ymm.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP = path.join(__dirname, '.tmp-gql');
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const LOG_PATH = path.join(__dirname, 'data', 'import-150-run.log');
const REPORT_PATH = path.join(__dirname, 'data', 'import-150-recovered-report.json');
const dryRun = process.argv.includes('--dry-run');

const JUNK_MODEL_RE =
  /\bis split\b|without\s*(power|anti-theft)|\bonly\b|coupe\s*only|sedan\s*only|version\s*is|must\s*match|late\s+honda|and\s+honda|town\s*amp|most\s+models|\snon\b|\bhead\b|IYZ-|NT\d|OSLOKA|YG0G|HUFGM|\b0EX|\b0SPT|cross\s*county|convertible\s*only|platinum\s*canadian|\bPN\b|^- -|\btoyota\s+toyota\b|\(4dr\)|\(2-door\)|hatchback|sedan|coupe|raptor|red\s*eye|grand\s*voyager|\*\*\*/i;
const INVALID_MODEL_NAME_RE =
  /^(fem|gm|gmc|srt|town|jeep|dart|os|benz|cas|series|nt1|nt8|nt1-tx9|nt8-tx9|iyz|yg0g|hufig|osloka)$/i;

function shopifyGql(query, variables) {
  fs.mkdirSync(TMP, { recursive: true });
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const qPath = path.join(TMP, `rec-${id}.graphql`);
  const vPath = path.join(TMP, `rec-${id}.json`);
  fs.writeFileSync(qPath, query.trim(), 'utf8');
  let varFlag = '';
  if (variables != null) {
    fs.writeFileSync(vPath, JSON.stringify(variables), 'utf8');
    varFlag = `--variable-file "${vPath}"`;
  }
  const out = execSync(
    `shopify store execute --store ${STORE} --query-file "${qPath}" ${varFlag} --json`,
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

function handlesFromLog() {
  const buf = fs.readFileSync(LOG_PATH);
  const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le') : buf.toString('utf8');
  return [
    ...new Set(
      [...text.matchAll(/\[created\]\s+(gap-[^\s]+)/g)].map((m) => m[1].trim())
    ),
  ];
}

function expandYears(raw) {
  const out = [];
  for (const part of String(raw || '').split(',')) {
    const m = part.trim().match(/^((?:19|20)\d{2})(?:\s*-\s*((?:19|20)\d{2}))?$/);
    if (!m) continue;
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;
    for (let y = start; y <= end && y <= start + 25; y++) out.push(y);
  }
  return out;
}

function normalizeMake(make) {
  return make === 'Landrover' ? 'Land Rover' : make;
}

function normalizeRecoveredModel(model) {
  let m = String(model || '')
    .replace(/&amp;/gi, '&')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bCAS\s+/i, '')
    .replace(/\bSubaru\s+Subaru\b/gi, 'Subaru')
    .replace(/\bJaguar\s+Jaguar\b/gi, 'Jaguar')
    .replace(/\bToyota\s+Toyota\b/gi, 'Toyota')
    .replace(/\s+-\s+Series\b/i, ' Series')
    .replace(/\bF250\b/i, 'F-250')
    .replace(/\bF350\b/i, 'F-350')
    .replace(/\bF150\b/i, 'F-150')
    .replace(/\bF-Series\s+150\b/i, 'F-150')
    .replace(/\bRav4\b/i, 'RAV4')
    .replace(/\bMx5\b/i, 'MX-5')
    .replace(/\bMiata\b/i, 'Miata')
    .replace(/\bLr2\b/i, 'LR2')
    .replace(/\bQx30\b/i, 'QX30')
    .replace(/\bQx56\b/i, 'QX56')
    .replace(/\bQx80\b/i, 'QX80')
    .replace(/\bZdx\b/i, 'ZDX')
    .replace(/\bSrx\b/i, 'SRX')
    .replace(/\bAts\b/i, 'ATS')
    .replace(/\bCts\b/i, 'CTS')
    .replace(/\bXts\b/i, 'XTS')
    .replace(/\bCt6\b/i, 'CT6')
    .replace(/\bCt5\b/i, 'CT5')
    .replace(/\bCt4\b/i, 'CT4')
    .replace(/\bCr-v\b|\bcrv\b/i, 'CR-V')
    .replace(/\bHr-v\b|\bhrv\b/i, 'HR-V')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^ux$/i.test(m)) m = 'UX';
  if (/^a8$/i.test(m)) m = 'A8';
  return m;
}

function isBadRecoveredModel(model) {
  const m = String(model || '').trim();
  if (!m) return true;
  if (JUNK_MODEL_RE.test(m) || INVALID_MODEL_NAME_RE.test(m)) return true;
  if (/(IYZ|IYDZ|NT\d|LX8|OSLOKA|YG0|YGO|HUFGM|HYQ|KR55|CWT|M3N|NBG|OHT|OUC|WAZ|SY5|TQ8|FCC)/i.test(m)) {
    return true;
  }
  if (/[A-Z0-9]{4,}-[A-Z0-9-]{3,}/i.test(m)) return true;
  if (/[/*]/.test(m)) return true;
  if (/^xt$/i.test(m)) return true;
  return false;
}

function fitmentFromDescription(html) {
  const rows = [];
  const re =
    /<tr[^>]*>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>(.*?)<\/td>\s*<\/tr>/gi;
  for (const m of html.matchAll(re)) {
    const make = normalizeMake(cleanField(m[1].replace(/<[^>]+>/g, '')));
    const model = normalizeRecoveredModel(
      sanitizeFitmentModel(cleanField(m[2].replace(/<[^>]+>/g, '')), make)
    );
    const years = expandYears(m[3].replace(/<[^>]+>/g, ''));
    if (
      !make ||
      !model ||
      !years.length ||
      !isValidModel(model) ||
      isBadRecoveredModel(model)
    ) {
      continue;
    }
    for (const year of years) rows.push({ make, model, year });
  }
  return consolidateFitmentEntries(rows);
}

function productByHandle(handle) {
  const data = shopifyGql(
    `query ($handle: String!) {
      productByHandle(handle: $handle) {
        id
        handle
        title
        descriptionHtml
        tags
      }
    }`,
    { handle }
  );
  return data.productByHandle;
}

function main() {
  const handles = handlesFromLog();
  const { header, rows } = parseExistingCsv(fs.readFileSync(CSV_PATH, 'utf8'));
  const handleNeedles = handles.map((h) => `>>${h}$$$`);
  for (const [key, line] of [...rows.entries()]) {
    if (handleNeedles.some((needle) => line.includes(needle))) rows.delete(key);
  }
  const report = [];
  let added = 0;

  for (const handle of handles) {
    const p = productByHandle(handle);
    if (!p) {
      report.push({ handle, missing: true });
      continue;
    }
    const fitment = fitmentFromDescription(p.descriptionHtml || '');
    const fitmentText = [];
    for (const r of fitment) {
      const key = rowKey(r.make, r.model, r.year);
      if (!rows.has(key)) added++;
      if (!dryRun) rows.set(key, ymmRow(r.make, r.model, r.year, handle));
      fitmentText.push(`${r.make} ${r.model} ${r.year}`);
    }
    report.push({
      handle,
      title: p.title,
      ymmCount: fitmentText.length,
      ymm: [...new Set(fitmentText)].slice(0, 12),
    });
  }

  if (!dryRun) {
    fs.writeFileSync(CSV_PATH, [header, ...rows.values()].join('\n') + '\n', 'utf8');
    fs.writeFileSync(REPORT_PATH, JSON.stringify({ recovered: report, added }, null, 2), 'utf8');
  }

  console.log(JSON.stringify({ handles: handles.length, added, report: REPORT_PATH }, null, 2));
  for (const r of report.filter((x) => !x.ymmCount).slice(0, 20)) {
    console.warn('[no ymm]', r.handle);
  }
}

main();
