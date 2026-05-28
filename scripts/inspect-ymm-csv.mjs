const url =
  'https://cdn.shopify.com/s/files/1/1101/5888/t/2/assets/s1zifj-t0_myshopify_com.csv?v=1776854626';
const text = await fetch(url).then((r) => r.text());
const lines = text.split(/\r?\n/).filter(Boolean).slice(1);
for (const q of ['Stinger', 'Ram 2500', 'Ram,2500', '2500,2019', 'gap-']) {
  const hits = lines.filter((l) => l.toLowerCase().includes(q.toLowerCase()));
  console.log(q, hits.length);
  hits.slice(0, 3).forEach((l) => console.log(' ', l));
}
