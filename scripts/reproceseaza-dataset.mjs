// Reproceseaza un dataset deja colectat cu regulile v1.0.3 (deduplicare, descriere, localizare). Nicio cerere.
// Folosire: node scripts/reproceseaza-dataset.mjs itemi.json [iesire.json]
// itemi.json = lista de itemi din Apify sau { items: [...] } (formatul salvat de motor in date/test/brut_apify_romjob/).
import { readFileSync, writeFileSync } from 'node:fs';
import { adKey, classifyLocation, cleanDescription } from '../src/lib.js';

const [, , inPath, outPath] = process.argv;
if (!inPath) {
    console.error('Folosire: node scripts/reproceseaza-dataset.mjs itemi.json [iesire.json]');
    process.exit(1);
}
const raw = JSON.parse(readFileSync(inPath, 'utf8'));
const items = Array.isArray(raw) ? raw : raw.items;

const seen = new Map();
let duplicates = 0;
let duplicatesDifferent = 0;
for (const it of items) {
    const key = it.adKey || adKey(it.url);
    if (seen.has(key)) {
        duplicates++;
        const a = { ...seen.get(key), observedAt: null };
        const b = { ...it, observedAt: null };
        if (JSON.stringify(a) !== JSON.stringify(b)) duplicatesDifferent++;
        continue;
    }
    seen.set(key, it);
}

const out = [];
const stat = { itemi: items.length, unice: seen.size, duplicate: duplicates, duplicateCuContinutDiferit: duplicatesDifferent,
    descriereSchimbata: 0, idAnuntEliminat: 0, peCategorie: {}, localizare: {}, localizarePeCategorie: {}, deVerificat: 0 };
for (const [key, it] of seen) {
    let county = it.county;
    let city = it.city;
    if (!county && !city && it.location) [county, city] = String(it.location).split(',').map((s) => s.trim()).filter(Boolean);
    const description = cleanDescription(it.description);
    if ((description || '') !== (it.description || '').trim()) stat.descriereSchimbata++;
    if (/ID anun[tț]\s*:?\s*\d+\s*$/i.test(it.description || '')) stat.idAnuntEliminat++;
    const loc = classifyLocation({ county, city, country: it.country, title: it.title, description });
    const cat = (it.sourceCategories || []).includes('medicina-umana')
        ? ((it.sourceCategories || []).length > 1 ? 'ambele' : 'medicina-umana') : 'doar munca-in-strainatate';
    stat.peCategorie[cat] = (stat.peCategorie[cat] || 0) + 1;
    stat.localizare[loc.locationType] = (stat.localizare[loc.locationType] || 0) + 1;
    stat.localizarePeCategorie[`${cat} / ${loc.locationType}`] = (stat.localizarePeCategorie[`${cat} / ${loc.locationType}`] || 0) + 1;
    if (loc.locationReview) stat.deVerificat++;
    out.push({ ...it, adKey: key, county: county || null, city: city || null, description, ...loc });
}
console.log(JSON.stringify(stat, null, 1));
for (const r of out.filter((x) => x.locationType === 'strainatate' || x.locationReview)) {
    console.log(`  ${r.locationType}${r.locationReview ? ' (de verificat)' : ''} | ${r.locationEvidence} | ${String(r.title).slice(0, 60)} | ${(r.sourceCategories || []).join('+')}`);
}
if (outPath) writeFileSync(outPath, JSON.stringify(out, null, 1));
