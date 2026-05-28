/**
 * Upload assets/s1zifj-t0_myshopify_com.csv to live theme for EasySearch.
 *   node scripts/bks-push-ymm-csv.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getAccessToken, STORE, API_VERSION } from './bks-shopify-rest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.join(__dirname, '..', 'assets', 's1zifj-t0_myshopify_com.csv');
const ASSET_KEY = 'assets/s1zifj-t0_myshopify_com.csv';
const THEME_ID = process.env.BKS_THEME_ID || '157443686597';

const token = getAccessToken();
const value = fs.readFileSync(CSV_PATH, 'utf8');
console.log('Uploading', value.split('\n').length, 'lines → theme', THEME_ID);

const res = await fetch(
  `https://${STORE}/admin/api/${API_VERSION}/themes/${THEME_ID}/assets.json`,
  {
    method: 'PUT',
    headers: {
      'X-Shopify-Access-Token': token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ asset: { key: ASSET_KEY, value } }),
  }
);
const body = await res.json();
if (!res.ok) {
  console.error(res.status, JSON.stringify(body).slice(0, 800));
  process.exit(1);
}
console.log('OK:', body.asset?.key, body.asset?.updated_at);
