/**
 * Upload merged EasySearch CSV to theme asset (same path EasySearch reads).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getAccessToken, STORE, API_VERSION } from './bks-shopify-rest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mergedPath = path.join(__dirname, 'data', 'easysearch-merged.csv');
const ASSET_KEY = 'assets/s1zifj-t0_myshopify_com.csv';
const THEME_ID = process.env.BKS_THEME_ID || '157410656453';

if (!fs.existsSync(mergedPath)) {
  console.error('Missing', mergedPath, '— run bks-easysearch-sync-mainland.mjs first');
  process.exit(1);
}

const token = getAccessToken();
const value = fs.readFileSync(mergedPath, 'utf8');
console.log('Uploading', value.split('\n').length, 'lines to theme', THEME_ID, ASSET_KEY);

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
  console.error(res.status, JSON.stringify(body).slice(0, 500));
  process.exit(1);
}
console.log('OK:', body.asset?.public_url || body.asset?.key);
console.log('EasySearch may cache CSV — hard-refresh storefront or wait a few minutes.');
