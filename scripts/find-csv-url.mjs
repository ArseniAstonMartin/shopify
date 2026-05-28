const candidates = [
  'https://cdn.shopify.com/s/files/1/1101/5888/t/2/assets/s1zifj-t0_myshopify_com.csv',
  'https://cdn.shopify.com/s/files/1/1101/5888/t/157410656453/assets/s1zifj-t0_myshopify_com.csv',
  'https://bestkeyshop.com/cdn/shop/t/2/assets/s1zifj-t0_myshopify_com.csv',
];
for (const url of candidates) {
  const r = await fetch(url + '?v=' + Date.now());
  const t = await r.text();
  const n = t.split('\n').filter((l) => /Kia,Stinger,2019/.test(l)).length;
  console.log(r.status, n, 'lines', t.split('\n').length, url);
}
