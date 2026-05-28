const html = await fetch('https://bestkeyshop.com/?_=' + Date.now()).then((r) => r.text());
const csvUrls = [...html.matchAll(/https?:[^"'\s]+s1zifj[^"'\s]*\.csv[^"'\s]*/gi)].map((m) => m[0]);
console.log('csv urls in page', csvUrls);
