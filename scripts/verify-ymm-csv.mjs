const urls = [
  'https://cdn.shopify.com/s/files/1/1101/5888/t/2/assets/s1zifj-t0_myshopify_com.csv',
  'https://cdn.shopify.com/s/files/1/1101/5888/t/157410656453/assets/s1zifj-t0_myshopify_com.csv',
];
for (const url of urls) {
  try {
    const r = await fetch(url);
    const t = await r.text();
    const st = t.split('\n').filter((l) => /Kia,Stinger,2019/.test(l));
    console.log(url, r.status, 'lines', t.split('\n').length, 'stinger2019', st.length);
    st.slice(0, 3).forEach((l) => console.log(' ', l.trim()));
  } catch (e) {
    console.log(url, e.message);
  }
}
