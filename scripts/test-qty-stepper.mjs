import { chromium } from 'playwright';

const URLS = [
  'http://127.0.0.1:9292/collections/all',
  'https://s1zifj-t0.myshopify.com/collections/all',
];

async function runOnPage(page, label) {
  await page.evaluate(async () => {
    await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.bks-product-card .bks-cart-form', {
    state: 'attached',
    timeout: 20000,
  });
  await page.waitForFunction(() => window.__qtyCartFixLoaded === true, null, {
    timeout: 10000,
  });

  const card = page.locator('.bks-product-card').first();
  await card.hover();
  const form = card.locator('.bks-cart-form');
  const input = form.locator('input[name="quantity"]');
  const plus = form.locator('.bks-qty-plus');
  const minus = form.locator('.bks-qty-minus');
  const addBtn = form.locator('.tt-btn-addtocart');

  const max = await form.evaluate((el) => {
    const id = el.querySelector('input[name="id"]')?.value;
    const raw = el.getAttribute('data-bks-inventory') || '';
    for (const part of raw.split(',')) {
      if (!part) continue;
      const i = part.indexOf(':');
      if (part.slice(0, i) === id) return Number(part.slice(i + 1));
    }
    return null;
  });

  console.log(`[${label}] max inventory:`, max);

  await addBtn.click({ force: true });
  await page.waitForFunction(
    () => {
      const f = document.querySelector('.bks-product-card .bks-cart-form');
      return f && f.classList.contains('in-cart');
    },
    null,
    { timeout: 10000 }
  );
  await page.waitForFunction(
    () => !document.querySelector('.bks-qty-counter.is-syncing'),
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(200);

  let qty = Number(await input.inputValue());
  console.log(`[${label}] after add:`, qty);
  if (qty !== 1) throw new Error(`after add expected 1 got ${qty}`);

  for (let i = 0; i < 8; i++) {
    const before = Number(await input.inputValue());
    await plus.click({ force: true });
    await page.waitForTimeout(400);
    const after = Number(await input.inputValue());
    const expected = Math.min(before + 1, max && max < 9999 ? max : before + 1);
    if (after !== expected) {
      throw new Error(`plus #${i + 1}: ${before} -> ${after}, expected ${expected}`);
    }
  }

  qty = Number(await input.inputValue());
  console.log(`[${label}] after 8 plus:`, qty);

  for (let i = 0; i < 4; i++) {
    const before = Number(await input.inputValue());
    await minus.click({ force: true });
    await page.waitForTimeout(400);
    const after = Number(await input.inputValue());
    if (after !== before - 1) {
      throw new Error(`minus #${i + 1}: ${before} -> ${after}, expected ${before - 1}`);
    }
  }

  qty = Number(await input.inputValue());
  console.log(`[${label}] after 4 minus:`, qty);

  await page.waitForFunction(() => window.__bksQtyIsIdle && window.__bksQtyIsIdle(), null, {
    timeout: 20000,
  });
  await page.waitForTimeout(300);

  const variantId = await form.evaluate((el) => el.querySelector('input[name="id"]')?.value);
  const cart = await page.evaluate(async () => {
    const r = await fetch('/cart.js', { credentials: 'same-origin' });
    return r.json();
  });
  const uiQty = Number(await input.inputValue());
  const line = (cart.items || []).find((it) => String(it.variant_id) === String(variantId));
  const cartQty = line ? line.quantity : 0;
  console.log(`[${label}] UI=${uiQty} cart=${cartQty}`);
  if (uiQty !== cartQty) {
    throw new Error(`UI/cart mismatch UI=${uiQty} cart=${cartQty}`);
  }

  console.log(`[${label}] PASS`);
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();

let passed = false;
for (const url of URLS) {
  try {
    console.log('Testing', url);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if ((await page.title()).includes('Just a moment')) {
      console.log('Skipped (Cloudflare):', url);
      continue;
    }
    await runOnPage(page, url);
    passed = true;
    break;
  } catch (err) {
    console.error('Failed on', url, '-', err.message);
  }
}

await browser.close();
if (!passed) {
  console.error('No environment passed automated test');
  process.exit(1);
}
