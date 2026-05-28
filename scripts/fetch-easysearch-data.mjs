const html = await fetch('https://bestkeyshop.com/').then((r) => r.text());
for (const pat of [/easysearch[^]{0,2000}/gi, /ymm[^]{0,500}/gi, /"years?":/gi]) {
  const m = html.match(pat);
  if (m) console.log('---', pat, '---\n', [...new Set(m)].slice(0, 3).join('\n---\n').slice(0, 1500));
}
const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)]
  .map((m) => m[1])
  .filter((s) => /easysearch|ymm|vehicle/i.test(s));
console.log('script blocks', scripts.length);
for (const s of scripts.slice(0, 2)) console.log(s.slice(0, 1200));
