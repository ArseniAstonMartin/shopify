const html = await fetch('https://bestkeyshop.com/').then((r) => r.text());
const src = html.match(/src="([^"]*easysearch[^"]*\.js)"/i)?.[1];
console.log('src', src);
if (src) {
  const url = src.startsWith('http') ? src : `https://bestkeyshop.com${src}`;
  const js = await fetch(url).then((r) => r.text());
  const hits = [...js.matchAll(/["'](\/[^"']{5,80})["']/g)]
    .map((m) => m[1])
    .filter((p) => /easy|ymm|database|search|api/i.test(p));
  console.log([...new Set(hits)].slice(0, 40));
}
