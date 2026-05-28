/**
 * Register bks-force-fix.js as Shopify ScriptTag (survives cached theme HTML).
 */
import { getAccessToken, STORE, API_VERSION } from './bks-shopify-rest.mjs';

const SRC =
  'https://bestkeyshop.com/cdn/shop/t/12/assets/bks-force-fix.js?v=20260525fix';
const token = getAccessToken();

const listRes = await fetch(`https://${STORE}/admin/api/${API_VERSION}/script_tags.json`, {
  headers: { 'X-Shopify-Access-Token': token },
});
const list = await listRes.json();
const existing = (list.script_tags || []).find((t) => t.src && t.src.includes('bks-force-fix'));

if (existing) {
  console.log('ScriptTag already exists:', existing.id, existing.src);
  process.exit(0);
}

const res = await fetch(`https://${STORE}/admin/api/${API_VERSION}/script_tags.json`, {
  method: 'POST',
  headers: {
    'X-Shopify-Access-Token': token,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    script_tag: { event: 'onload', display_scope: 'online_store', src: SRC },
  }),
});

const body = await res.json();
if (!res.ok) {
  console.error(res.status, body);
  process.exit(1);
}
console.log('Created ScriptTag:', body.script_tag?.id, SRC);
