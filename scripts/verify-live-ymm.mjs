const html = await fetch(
  'https://s1zifj-t0.myshopify.com/?preview_theme_id=157410656453&_=' + Date.now()
).then((r) => r.text());
const m = html.match(/bksEasysearchDbUrl\s*=\s*"([^"]+)"/);
console.log('preview override', m?.[1]);
if (m) {
  const csv = await fetch(m[1]).then((r) => r.text());
  console.log('lines', csv.split('\n').length, 'stinger2019', csv.split('\n').filter((l) => /Kia,Stinger,2019/.test(l)).length);
}
