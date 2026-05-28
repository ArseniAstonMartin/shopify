import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto('https://s1zifj-t0.myshopify.com/collections/all', {
  waitUntil: 'domcontentloaded',
  timeout: 60000,
});
await page.waitForTimeout(8000);
const info = await page.evaluate(() => ({
  title: document.title,
  bodyLen: document.body?.innerHTML?.length || 0,
  password: !!document.querySelector('#password'),
  bksCards: document.querySelectorAll('.bks-product-card').length,
  bksForms: document.querySelectorAll('.bks-cart-form').length,
  qtyCounters: document.querySelectorAll('.bks-qty-counter').length,
  ttCounters: document.querySelectorAll('.tt-input-counter').length,
  products: document.querySelectorAll('.tt-product, .product-parent').length,
  qtyScript: Array.from(document.querySelectorAll('script[src*="qty-cart"]')).map((s) => s.src),
  productsDesign: document.body.innerHTML.includes('bks-qty-counter'),
  firstFormHtml: document.querySelector('.bks-cart-form')?.outerHTML?.slice(0, 400) || null,
}));
console.log(JSON.stringify(info, null, 2));
await browser.close();
