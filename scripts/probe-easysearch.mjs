const urls = [
  'https://bestkeyshop.com/apps/easysearch-ymm/api/database',
  'https://bestkeyshop.com/apps/easysearch/api/database',
  'https://bestkeyshop.com/a/easysearch/database',
];
for (const u of urls) {
  try {
    const r = await fetch(u);
    const t = await r.text();
    console.log(u, r.status, t.slice(0, 200));
  } catch (e) {
    console.log(u, e.message);
  }
}
