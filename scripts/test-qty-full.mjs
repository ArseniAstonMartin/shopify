import { chromium } from 'playwright';

const URL = 'http://127.0.0.1:9292/collections/all';

async function waitIdle(page) {
  await page.waitForFunction(() => window.__bksQtyIsIdle && window.__bksQtyIsIdle(), null, {
    timeout: 30000,
  });
}

async function cartQty(page, variantId) {
  const cart = await page.evaluate(async () => {
    const r = await fetch('/cart.js', { credentials: 'same-origin' });
    return r.json();
  });
  const line = (cart.items || []).find((it) => String(it.variant_id) === String(variantId));
  return { cart, qty: line ? line.quantity : 0 };
}

async function testProduct(page, index, plus, minus) {
  const card = page.locator('.bks-product-card').nth(index);
  await card.hover();
  const form = card.locator('.bks-cart-form');
  const variantId = await form.evaluate((el) => el.querySelector('input[name="id"]').value);
  const input = form.locator('.bks-qty-counter input');

  await form.locator('.tt-btn-addtocart').click({ force: true });
  await waitIdle(page);
  let ui = Number(await input.inputValue());
  let { qty } = await cartQty(page, variantId);
  if (ui !== 1 || qty !== 1) throw new Error(`p${index} add: ui=${ui} cart=${qty}`);

  for (let i = 0; i < plus; i++) {
    const before = Number(await input.inputValue());
    await form.locator('[data-action="plus"]').click({ force: true });
    await waitIdle(page);
    const after = Number(await input.inputValue());
    if (after !== before + 1) throw new Error(`p${index} plus: ${before}->${after}`);
  }

  for (let i = 0; i < minus; i++) {
    const before = Number(await input.inputValue());
    await form.locator('[data-action="minus"]').click({ force: true });
    await waitIdle(page);
    const after = Number(await input.inputValue());
    if (after !== before - 1) throw new Error(`p${index} minus: ${before}->${after}`);
  }

  ui = Number(await input.inputValue());
  ({ qty } = await cartQty(page, variantId));
  if (ui !== qty) throw new Error(`p${index} mismatch ui=${ui} cart=${qty}`);
  console.log(`product ${index}: ok qty=${qty}`);
  return { variantId, qty };
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__qtyCartFixLoaded);
await page.evaluate(async () => {
  await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' });
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__qtyCartFixLoaded);

const p0 = await testProduct(page, 0, 3, 1);
const p1 = await testProduct(page, 1, 2, 0);

await page.locator('header .tt-cart .tt-dropdown-toggle').first().click({ force: true });
await page.waitForSelector('.tt-cart-list .bks-mini-remove, .tt-cart-list .header_delete_cartitem_js');
await page.locator('.tt-cart-list .bks-mini-remove, .tt-cart-list .header_delete_cartitem_js').first().click({ force: true });
await waitIdle(page);

const afterRemove = await cartQty(page, p0.variantId);
if (afterRemove.qty !== 0) throw new Error(`remove failed, qty=${afterRemove.qty}`);

console.log('PASS: add, +/-, multi-product, remove');
await browser.close();
