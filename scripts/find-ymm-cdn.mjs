const base = 'https://cdn.shopify.com/s/files/1/1101/5888/t';
const ids = [2, 3, 4, 5, 157410656453, 151128047813];
for (const id of ids) {
  const url = `${base}/${id}/assets/s1zifj-t0_myshopify_com.csv?v=${Date.now()}`;
  try {
    const r = await fetch(url);
    const t = await r.text();
    const st = t.split('\n').filter((l) => l.startsWith('Kia,Stinger,')).map((l) => l.split(',')[2]);
    console.log(id, r.status, 'lines', t.split('\n').length, 'stinger years', [...new Set(st)].sort().join(','));
  } catch (e) {
    console.log(id, e.message);
  }
}
