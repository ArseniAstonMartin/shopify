import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto('http://127.0.0.1:9292/collections/all', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__qtyCartFixLoaded);
await page.evaluate(() => fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' }));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__qtyCartFixLoaded);

for (const index of [0, 1]) {
  const card = page.locator('.bks-product-card').nth(index);
  await card.hover();
  await card.locator('.tt-btn-addtocart').click({ force: true });
}

await page.locator('header .tt-cart .tt-dropdown-toggle').first().click({ force: true });
await page.waitForTimeout(300);

const count = await page.locator('header .tt-cart-list .tt-item').count();
const titles = await page.locator('header .tt-cart-list .tt-title').allTextContents();
console.log('items in open mini cart (before idle):', count, titles);

await page.waitForFunction(() => window.__bksQtyIsIdle(), null, { timeout: 30000 });
const count2 = await page.locator('header .tt-cart-list .tt-item').count();
const titles2 = await page.locator('header .tt-cart-list .tt-title').allTextContents();
console.log('items after sync:', count2, titles2);

await browser.close();
