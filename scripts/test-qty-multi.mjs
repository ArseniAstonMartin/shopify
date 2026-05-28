import { chromium } from 'playwright';

const URL = 'http://127.0.0.1:9292/collections/all';

async function readQty(form) {
  return Number(await form.locator('input[name="quantity"]').inputValue());
}

async function waitIdle(page) {
  await page.waitForFunction(() => window.__bksQtyIsIdle && window.__bksQtyIsIdle(), null, {
    timeout: 20000,
  });
}

async function getCartQty(page, variantId) {
  const cart = await page.evaluate(async () => {
    const r = await fetch('/cart.js', { credentials: 'same-origin' });
    return r.json();
  });
  const line = (cart.items || []).find((it) => String(it.variant_id) === String(variantId));
  return { cart, qty: line ? line.quantity : 0, itemCount: cart.item_count || 0 };
}

async function testProduct(page, index, plusClicks, minusClicks) {
  const card = page.locator('.bks-product-card').nth(index);
  await card.hover();
  const form = card.locator('.bks-cart-form');
  const variantId = await form.evaluate((el) => el.querySelector('input[name="id"]')?.value);
  const max = await form.evaluate((el) => {
    const id = el.querySelector('input[name="id"]')?.value;
    const raw = el.getAttribute('data-bks-inventory') || '';
    for (const part of raw.split(',')) {
      if (!part) continue;
      const i = part.indexOf(':');
      if (part.slice(0, i) === id) return Number(part.slice(i + 1));
    }
    return 9999;
  });

  await form.locator('.tt-btn-addtocart').click({ force: true });
  await page.waitForFunction(
    (vid) => {
      const f = document.querySelectorAll('.bks-cart-form')[0];
      return document.querySelector('.bks-cart-form.in-cart');
    },
    variantId,
    { timeout: 10000 }
  );
  await waitIdle(page);

  let qty = await readQty(form);
  if (qty !== 1) throw new Error(`product ${index}: after add expected 1 got ${qty}`);

  for (let i = 0; i < plusClicks; i++) {
    const before = await readQty(form);
    await form.locator('[data-action="plus"]').click({ force: true });
    await waitIdle(page);
    const after = await readQty(form);
    const expected = Math.min(before + 1, max);
    if (after !== expected) {
      throw new Error(`product ${index} plus #${i + 1}: ${before}->${after}, expected ${expected}`);
    }
  }

  for (let i = 0; i < minusClicks; i++) {
    const before = await readQty(form);
    await form.locator('[data-action="minus"]').click({ force: true });
    await waitIdle(page);
    const after = await readQty(form);
    if (after !== before - 1) {
      throw new Error(`product ${index} minus #${i + 1}: ${before}->${after}`);
    }
  }

  await waitIdle(page);
  const uiQty = await readQty(form);
  const { qty: cartQty, itemCount } = await getCartQty(page, variantId);
  if (uiQty !== cartQty) {
    throw new Error(`product ${index} mismatch UI=${uiQty} cart=${cartQty}`);
  }

  console.log(`product ${index}: UI=${uiQty} cart=${cartQty} max=${max} totalItems=${itemCount}`);
  return { variantId, uiQty, cartQty, itemCount };
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('.bks-product-card .bks-cart-form', { state: 'attached' });
await page.waitForFunction(() => window.__qtyCartFixLoaded === true);
await page.evaluate(async () => {
  await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__qtyCartFixLoaded === true);

const p0 = await testProduct(page, 0, 4, 2);
const p1 = await testProduct(page, 1, 3, 1);

await waitIdle(page);
const cart = await page.evaluate(async () => {
  const r = await fetch('/cart.js', { credentials: 'same-origin' });
  return r.json();
});

if ((cart.item_count || 0) !== p0.uiQty + p1.uiQty) {
  throw new Error(`total mismatch: cart count=${cart.item_count} expected ${p0.uiQty + p1.uiQty}`);
}

for (const expected of [p0, p1]) {
  const line = (cart.items || []).find((it) => String(it.variant_id) === String(expected.variantId));
  if (!line || line.quantity !== expected.uiQty) {
    throw new Error(`variant ${expected.variantId} not ${expected.uiQty} in cart`);
  }
}

console.log('PASS: two products, strict +/-1, cart synced');
await browser.close();
