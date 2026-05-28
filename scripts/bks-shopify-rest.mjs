/** Shared REST helpers for Shopify Admin (CLI token). */
import fs from 'fs';
import os from 'os';
import path from 'path';

export const STORE = 's1zifj-t0.myshopify.com';
export const API_VERSION = '2024-10';

export function getAccessToken() {
  const cfgPath = path.join(
    os.homedir(),
    'AppData/Roaming/shopify-cli-store-nodejs/Config/config.json'
  );
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const block = Object.values(raw)[0];
  const sessions = block?.myshopify?.com?.sessionsByUserId || {};
  const session = Object.values(sessions)[0];
  if (!session?.accessToken) {
    throw new Error('Shopify CLI token missing. Run: shopify store auth --store s1zifj-t0.myshopify.com');
  }
  return session.accessToken;
}

export function gidToNumericId(gid) {
  return gid.split('/').pop();
}

export async function updateVariantPriceSku(variantGid, { price, sku }, token = getAccessToken()) {
  const numericId = gidToNumericId(variantGid);
  const url = `https://${STORE}/admin/api/${API_VERSION}/variants/${numericId}.json`;
  const variant = { id: Number(numericId) };
  if (price != null) variant.price = String(price);
  if (sku != null) variant.sku = String(sku);
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      'X-Shopify-Access-Token': token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ variant }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`variant ${numericId}: ${res.status} ${text.slice(0, 150)}`);
  }
  return res.json();
}

export async function publishProductToOnlineStore(productGid, token = getAccessToken()) {
  const numericId = gidToNumericId(productGid);
  const url = `https://${STORE}/admin/api/${API_VERSION}/products/${numericId}.json`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      'X-Shopify-Access-Token': token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      product: {
        id: Number(numericId),
        status: 'active',
        published_at: new Date().toISOString(),
      },
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`publish ${numericId}: ${res.status} ${text.slice(0, 150)}`);
  }
  return res.json();
}
