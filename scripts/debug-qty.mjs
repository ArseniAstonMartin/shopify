import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on('console', (m) => console.log('CON:', m.text()));
page.on('pageerror', (e) => console.log('ERR:', e.message));

await page.goto('http://127.0.0.1:9292/collections/all', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__qtyCartFixLoaded);
await page.evaluate(() => fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' }));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__qtyCartFixLoaded);

const form = page.locator('.bks-product-card').first().locator('.bks-cart-form');
await page.locator('.bks-product-card').first().hover();
await form.locator('.tt-btn-addtocart').click({ force: true });
await page.waitForFunction(() => document.querySelector('.bks-cart-form.in-cart'));
await page.waitForFunction(() => window.__bksQtyIsIdle());

const inv = await form.getAttribute('data-bks-inventory');
const vid = await form.locator('input[name="id"]').inputValue();
const plus = form.locator('[data-action="plus"]');
console.log('variant:', vid);
console.log('inventory snippet:', inv?.slice(0, 200));
console.log('qty after add:', await form.locator('input[name="quantity"]').inputValue());
console.log('plus disabled:', await plus.isDisabled());
console.log('in-cart class:', await form.getAttribute('class'));

await plus.click({ force: true });
await page.waitForFunction(() => window.__bksQtyIsIdle(), null, { timeout: 15000 }).catch(() => {
  console.log('NOT IDLE after plus');
});

console.log('qty after plus:', await form.locator('input[name="quantity"]').inputValue());

const cartText = await page.evaluate(async () => {
  const r = await fetch('/cart.js', { headers: { Accept: 'application/json' } });
  return { type: r.headers.get('content-type'), status: r.status, body: (await r.text()).slice(0, 200) };
});
console.log('cart:', cartText);

await browser.close();
