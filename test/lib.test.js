// Teste offline: `node --test`. Paginile sunt SINTETICE, construite dupa structura citita de actor
// (etichetele „Numele companiei”, „Valabil din”, „ID anunț”, „Descriere” si datele JobPosting). Nicio cerere.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
    adKey, blockReason, buildReport, classifyLocation, cleanDescription, extractListingLinks, maxPageIdentified,
    escapeControlInStrings, listingUrl, parseDetail, parseJobPosting, parsePublishedText,
} from '../src/lib.js';
import { FULL, KW, adUrl, detailPage, fakeSite, listingHtml, simulate } from './simulator.js';

// ------------------------------------------------------------------ functii mici

test('cheia anuntului = ultimul segment din URL', () => {
    assert.equal(adKey(adUrl('medicina-umana', 'asistent', '940588052dd476102i71dg6gf6if6hh4')), '940588052dd476102i71dg6gf6if6hh4');
    assert.equal(adKey(`${adUrl('medicina-umana', 'a', 'k9')}?utm=1#x`), 'k9');
    assert.equal(adKey('https://www.romjob.ro/'), null);
});

test('linkurile din lista: canonice, fara alte site-uri, fara repetari', () => {
    const u = adUrl('medicina-umana', 'a', 'k1');
    const links = extractListingLinks(listingHtml([u, u, '/anunturi/locuri-de-munca/medicina-umana/anunt/b/k2.html']));
    assert.deepEqual(links, [u, 'https://www.romjob.ro/anunturi/locuri-de-munca/medicina-umana/anunt/b/k2.html']);
    assert.equal(maxPageIdentified(listingHtml([], 7)), 7);
    assert.equal(maxPageIdentified('<a href="/x">'), null);
});

test('limitarea accesului e recunoscuta si cand raspunsul e 200', () => {
    assert.equal(blockReason(429, ''), 'http_429');
    assert.equal(blockReason(403, ''), 'http_403');
    assert.equal(blockReason(200, '<title>Just a moment...</title>'), 'challenge');
    assert.equal(blockReason(200, '<html>ok</html>'), null);
});

test('JobPosting: obiect, lista, @graph, JSON invalid', () => {
    const a = '<script type="application/ld+json">{bad json</script><script type="application/ld+json">[{"@type":"Organization"},{"@type":"JobPosting","title":"X"}]</script>';
    assert.equal(parseJobPosting(a).title, 'X');
    const g = '<script type="application/ld+json">{"@graph":[{"@type":"JobPosting","title":"Y"}]}</script>';
    assert.equal(parseJobPosting(g).title, 'Y');
    assert.equal(parseJobPosting('<html></html>'), null);
});

test('descrierea: fara „ID anunț”, fara randuri de interfata, fara telefon, fara HTML', () => {
    const d = cleanDescription('<p>Angajam infirmiera&nbsp;cu experienta.</p><p>Tel 0722 123 456</p>\nVezi telefon\nRaporteaza anuntul\nultimul rand ID anunț: 1795114663');
    assert.equal(d.replace(/\n+/g, '\n'), 'Angajam infirmiera cu experienta.\nTel [numar de telefon eliminat]\nultimul rand');
    assert.equal(cleanDescription(''), null);
});

test('data afisata se citeste fara completari', () => {
    assert.equal(parsePublishedText('Valabil din 10.12.2026 09:19'), '2026-12-10T09:19:00');
    assert.equal(parsePublishedText('ieri'), null);
});

test('localizarea e separata de categoria Romjob', () => {
    assert.equal(classifyLocation({ county: 'Prahova', title: 'Infirmieri - Irlanda' }).locationType, 'strainatate');
    assert.equal(classifyLocation({ county: 'Bucuresti', title: 'Ophthalmologist, Marseille, France' }).locationEvidence, 'titlu: marseille');
    assert.equal(classifyLocation({ county: 'Bucuresti', city: 'Sector 2', title: 'Asistent medical' }).locationType, 'romania');
    assert.equal(classifyLocation({ county: 'Timis', city: 'Timisoara', title: 'angajam infirmiera' }).locationType, 'romania');
    assert.equal(classifyLocation({ country: 'DE', title: 'Pflegekraft' }).locationType, 'strainatate');
    const r = classifyLocation({ county: 'Brasov', title: 'Asistent medical', description: 'experienta in Germania constituie avantaj' });
    assert.deepEqual([r.locationType, r.locationReview], ['romania', true]);
    assert.equal(classifyLocation({ title: 'Asistent' }).locationType, 'necunoscut');
});

test('anuntul: datele separate, nimic inventat, compania din JobPosting cand lipseste pe pagina', () => {
    const p = detailPage({ id: '111', title: 'Asistent medical - Cluj' });
    const { item } = parseDetail({ url: adUrl('medicina-umana', 'asistent', 'k1'), ...p, sourceCategories: ['medicina-umana'],
        keywords: KW, observedAt: '2026-12-11T09:00:00.000Z' });
    assert.equal(item.datePosted, '2026-11-26T10:00:00+02:00');
    assert.equal(item.publishedAtText, 'Valabil din 10.12.2026 09:19');
    assert.equal(item.publishedAtLocal, '2026-12-10T09:19:00');
    assert.equal(item.observedAt, '2026-12-11T09:00:00.000Z');
    assert.equal(item.descriptionSource, 'jobposting');
    assert.equal(item.adKey, 'k1');
    assert.equal(item.locationType, 'romania');
    assert.equal(item.medicalClassification, 'medical');

    const fara = detailPage({ id: '112', title: 'Infirmiera', jp: false });
    fara.lines = fara.lines.filter((l) => l !== 'Numele companiei' && l !== 'Clinica Test SRL');
    const b = parseDetail({ url: adUrl('menaj', 'inf', 'k2'), ...fara, keywords: KW, observedAt: 'x' }).item;
    assert.equal(b.datePosted, null);
    assert.equal(b.company, null);
    assert.equal(b.companySource, null);
    assert.equal(b.descriptionSource, 'pagina');
    assert.equal(b.description, 'Angajam asistent medical generalist cu experienta.');

    const nid = detailPage({ id: '113', title: 'X' });
    nid.lines = nid.lines.filter((l) => !l.startsWith('ID anun'));
    assert.equal(parseDetail({ url: adUrl('x', 'y', 'k3'), ...nid, keywords: KW }).skip, 'fara_id');
});

test('clasificarea medicala: titlu -> medical, doar descriere -> needs_review', () => {
    const p = detailPage({ id: '1', title: 'Lucrator comercial', desc: 'Oferim asigurare medicala privata.' });
    assert.equal(parseDetail({ url: adUrl('vanzari', 'l', 'k'), ...p, keywords: KW }).item.medicalClassification, 'needs_review');
    const q = detailPage({ id: '2', title: 'Sofer', desc: 'Livrari in zona.' });
    assert.equal(parseDetail({ url: adUrl('transport', 's', 'k'), ...q, keywords: KW }).item.medicalClassification, 'non_medical');
});


test('rulare completa: toate verificarile trec, bilantul se inchide', () => {
    const site = fakeSite();
    const { state, dataset } = simulate(site, FULL);
    const rep = buildReport(state);
    assert.equal(rep.status, 'completed', JSON.stringify(rep.completenessChecks.filter((c) => !c.ok)));
    assert.equal(rep.complete, true);
    assert.equal(rep.discovered, 120 + 60 - 3);
    assert.equal(rep.saved, 177);
    assert.equal(dataset.length, 177);
    assert.equal(new Set(dataset.map((d) => d.adKey)).size, 177);
    assert.equal(rep.sources['medicina-umana'].endReason, 'last_page');
    assert.equal(rep.sources['medicina-umana'].pagesIdentified, 3);
    assert.equal(rep.sources['medicina-umana'].pagesProcessed, 3);
    // anuntul din ambele categorii: o singura data, cu ambele categorii
    const both = dataset.filter((d) => d.sourceCategories.length === 2);
    assert.equal(both.length, 3);
});

test('429 la o pagina de anunt: oprire imediata, rulare ACCES LIMITAT, nicio cerere in plus', () => {
    const site = fakeSite({ faults: { 'detail:10': { statusCode: 429, html: '' } } });
    const { state, dataset } = simulate(site, FULL);
    const rep = buildReport(state);
    assert.equal(rep.status, 'access_limited');
    assert.equal(rep.complete, false);
    assert.equal(dataset.length, 9);
    assert.equal(rep.processed, 10);
    assert.equal(rep.errorCounts.http_429, 1);
});

test('429 ca eroare de cerere (failedRequestHandler) are acelasi efect', () => {
    const site = fakeSite({ faults: { 'detail:5': { fail: 'Request blocked - received 429 status code.' } } });
    const rep = buildReport(simulate(site, FULL).state);
    assert.equal(rep.status, 'access_limited');
});

test('pagina de verificare Cloudflare cu 200 in lista: acces limitat, nu „sfarsit de lista”', () => {
    const site = fakeSite({ faults: { 'list:medicina-umana:2': { statusCode: 200, html: '<title>Just a moment...</title>' } } });
    const rep = buildReport(simulate(site, FULL).state);
    assert.equal(rep.status, 'access_limited');
    assert.equal(rep.sources['medicina-umana'].endReason, 'access_limited');
});

test('pagina de lista goala fara paginare care s-o explice: partiala', () => {
    const site = fakeSite({ faults: { 'list:medicina-umana:2': { statusCode: 200, html: '<html><body>nimic</body></html>' } } });
    const rep = buildReport(simulate(site, FULL).state);
    assert.equal(rep.status, 'partial');
    assert.equal(rep.sources['medicina-umana'].endReason, 'empty_page');
});

test('ultima pagina plina (50), urmata de pagina goala dupa paginare: completa', () => {
    const site = fakeSite({ med: [50, 50], abroad: [10], overlap: 0 });
    const rep = buildReport(simulate(site, FULL).state);
    assert.equal(rep.sources['medicina-umana'].endReason, 'last_page');
    assert.equal(rep.status, 'completed');
});

test('aceeasi situatie fara paginare vizibila: nu se poate dovedi sfarsitul -> partiala', () => {
    const site = fakeSite({ med: [50, 50], abroad: [10], overlap: 0, pagination: false });
    const rep = buildReport(simulate(site, FULL).state);
    assert.equal(rep.sources['medicina-umana'].endReason, 'empty_page');
    assert.equal(rep.status, 'partial');
});

test('limita de pagini sau de anunturi: partiala, cu motivul scris', () => {
    const a = buildReport(simulate(fakeSite(), { ...FULL, maxPagesPerSource: 1 }).state);
    assert.equal(a.status, 'partial');
    assert.equal(a.sources['medicina-umana'].endReason, 'max_pages');
    const b = buildReport(simulate(fakeSite(), { ...FULL, maxDetailPages: 3 }).state);
    assert.equal(b.status, 'partial');
    assert.equal(b.saved, 3);
    assert.ok(b.notQueuedByLimit > 0);
});

test('anunt fara ID: sarit, numarat, rularea partiala', () => {
    const site = fakeSite();
    const url = Object.keys(site.ads)[4];
    const p = detailPage({ id: '0', title: 'Asistent' });
    p.lines = p.lines.filter((l) => !l.startsWith('ID anun'));
    site.ads[url] = { id: null, title: 'Asistent' };
    const orig = site.detail;
    site.detail = (u, c) => (u === url ? { statusCode: 200, ...p } : orig(u, c));
    const rep = buildReport(simulate(site, FULL).state);
    assert.equal(rep.skippedNoIdOrTitle, 1);
    assert.equal(rep.status, 'partial');
});

test('reluarea dupa intrerupere: nicio cerere repetata, niciun duplicat, rezultat identic', () => {
    const site = fakeSite();
    const whole = simulate(site, FULL);
    const first = simulate(site, FULL, { stopAfter: 40 });
    const second = simulate(site, FULL, { resumeFrom: first.snapshot, dataset: first.dataset });
    const rep = buildReport(second.state);
    assert.equal(first.requests + second.requests, whole.requests);
    assert.equal(second.dataset.length, 177);
    assert.equal(new Set(second.dataset.map((d) => d.adKey)).size, 177);
    assert.equal(rep.status, 'completed');
});

test('repornire de la zero cu datasetul deja scris (ca la v1.0.0): niciun duplicat', () => {
    const site = fakeSite();
    const first = simulate(site, FULL, { stopAfter: 60 });
    const n = first.dataset.length;
    const again = simulate(site, FULL, { dataset: first.dataset });
    assert.equal(again.dataset.length, 177);
    assert.equal(new Set(again.dataset.map((d) => d.adKey)).size, 177);
    assert.equal(buildReport(again.state).alreadySaved, n);
});

test('JobPosting cu rânduri noi nescăpate in descriere (cum le pune romjob)', () => {
    const raw = '{"@context":"https://schema.org","@type":"JobPosting","title":"Moasa",\n'
        + '"datePosted":"2026-12-07T15:07:00+02:00","description":"Rand 1\nRand 2\tcu tab"}';
    assert.throws(() => JSON.parse(raw));
    const html = `<script type="application/ld+json">${raw}</script>`;
    const jp = parseJobPosting(html);
    assert.equal(jp.datePosted, '2026-12-07T15:07:00+02:00');
    assert.equal(jp.description, 'Rand 1\nRand 2\tcu tab');
    assert.equal(escapeControlInStrings('{"a":"x\\"y"}'), '{"a":"x\\"y"}');
});

test('URL-urile de lista: fara filtrul commercial implicit, cu el doar la cerere (v1.1.0)', () => {
    assert.equal(listingUrl('medicina-umana'), 'https://www.romjob.ro/anunturi/locuri-de-munca/medicina-umana/?pagesize=50');
    assert.equal(listingUrl('medicina-umana', 3), 'https://www.romjob.ro/anunturi/locuri-de-munca/medicina-umana/?pagesize=50&pag=3');
    assert.equal(listingUrl('medicina-umana', 2, true),
        'https://www.romjob.ro/anunturi/locuri-de-munca/medicina-umana/?pagesize=50&commercial=true&pag=2');
    assert.equal(listingUrl('munca-in-strainatate'), 'https://www.romjob.ro/anunturi/?jobabroadonly=true&pagesize=50');
    assert.ok(!listingUrl('munca-in-strainatate', 1, false).includes('commercial'));
});

test('pagina cu sub 50 de anunturi, dar paginarea arata pagini dupa ea: lista continua', () => {
    const site = fakeSite({ med: [50, 20, 30], abroad: [10], overlap: 0 });
    const rep = buildReport(simulate(site, FULL).state);
    assert.equal(rep.sources['medicina-umana'].pagesProcessed, 3);
    assert.equal(rep.sources['medicina-umana'].newLinks, 100);
    assert.equal(rep.sources['medicina-umana'].endReason, 'last_page');
    assert.equal(rep.status, 'completed');
});
