import { chromium } from 'playwright';

async function waitIdle(page) {
  await page.waitForFunction(() => window.__bksQtyIsIdle && window.__bksQtyIsIdle(), null, {
    timeout: 30000,
  });
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();

await page.goto('http://127.0.0.1:9292/collections/all', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__qtyCartFixLoaded);
await page.evaluate(() => fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' }));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__qtyCartFixLoaded);

const form = page.locator('.bks-product-card').first().locator('.bks-cart-form');
await page.locator('.bks-product-card').first().hover();
await form.locator('.tt-btn-addtocart').click({ force: true });
await waitIdle(page);

await page.locator('header .tt-cart .tt-dropdown-toggle').first().click({ force: true });
await page.waitForSelector('.tt-cart-list .tt-item');

const remove = page.locator('.tt-cart-list .bks-mini-remove, .tt-cart-list .header_delete_cartitem_js').first();
console.log('remove count:', await remove.count());
console.log('remove html:', await remove.evaluate((el) => ({
  key: el.getAttribute('data-key'),
  variant: el.getAttribute('data-variant'),
  href: el.getAttribute('href'),
  classes: el.className,
})));

await remove.click({ force: true });
await waitIdle(page);

const cart = await page.evaluate(async () => {
  const r = await fetch('/cart.js', { headers: { Accept: 'application/json' } });
  return r.json();
});
console.log('cart after remove:', cart.item_count, cart.items?.map((i) => i.quantity));

await browser.close();
