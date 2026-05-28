import fs from 'fs';
import { parseCsvLine, cleanField, sanitizeFitmentModel } from './bks-mainland-ymm.mjs';

const existing = new Set();
for (const line of fs.readFileSync('assets/s1zifj-t0_myshopify_com.csv', 'utf8').split(/\r?\n/).slice(1)) {
  if (!line) continue;
  const p = parseCsvLine(line);
  const make = cleanField(p[0]);
  const model = sanitizeFitmentModel(cleanField(p[1]), make) || cleanField(p[1]);
  existing.add(`${make}|${model}`);
}

const base = 'https://uhs-hardware.com/collections/all/products.json';
const makes = 'Acura|Honda|Toyota|Lexus|Kia|Hyundai|Mazda|Nissan|Infiniti|Volvo|Volkswagen|Porsche|Ford|Chevrolet|Cadillac|Genesis|Audi|BMW';
const out = [];
for (let page = 1; page <= 60; page++) {
  const r = await fetch(`${base}?limit=250&page=${page}`, { signal: AbortSignal.timeout(45000) });
  if (!r.ok) break;
  const d = await r.json();
  const b = d.products || [];
  for (const p of b) {
    const t = p.title;
    if (/10\s*x|pack|shell|blade|emergency|universal|reusable|keyless entry remote shell/i.test(t)) continue;
    if (!/smart key|remote head key|flip key|remote key|keyless entry remote/i.test(t)) continue;
    const m = t.match(new RegExp(`^((?:20|19)\\d{2})(?:\\s*-\\s*((?:20|19)\\d{2}))?\\s+(${makes})\\s+([A-Za-z0-9 -]+?)\\s*/`));
    if (!m) continue;
    const make = m[3];
    const model = m[4].replace(/\s+\/.*$/, '').replace(/\s+\(.*/, '').trim();
    if (!model || /\b(key|remote|smart|oem|pn|fcc|driver|button|chip|mhz|with|without|only|sedan|coupe|hatchback|base|touring|sport|lx|ex|le|xle|limited|premium)\b/i.test(model)) continue;
    const key = `${make}|${model}`;
    if (existing.has(key)) continue;
    out.push({ h: p.handle, t, key, img: Boolean(p.images?.[0]?.src) });
  }
  if (b.length < 250) break;
}

for (const x of out.slice(0, 40)) console.log(`${x.key} | ${x.h} | ${x.t}`);
console.log('candidates', out.length);
