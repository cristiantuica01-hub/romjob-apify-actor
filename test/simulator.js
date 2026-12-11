// Site Romjob SINTETIC si simulatorul fluxului din main.js (coada, paginile de lista in fata, oprire la
// limitarea accesului, reluare). Folosit de teste si de scripts/raport-exemplu.mjs. Nicio cerere.
import { SOURCES, adKey, newState, onDetailPage, onListingPage, onRequestFailed, selectForDetail } from '../src/lib.js';

export const KW = ['medic', 'asistent medical', 'infirmi', 'stomat', 'nurse', 'farmac', 'kineto', 'ingrijit'];
export const FULL = { sources: Object.keys(SOURCES), maxPagesPerSource: 0, maxDetailPages: 0, requestDelaySecs: 3 };

// ------------------------------------------------------------------ pagini sintetice

export const adUrl = (cat, slug, key) => `https://www.romjob.ro/anunturi/locuri-de-munca/${cat}/anunt/${slug}/${key}.html`;
export function listingHtml(urls, maxPage) {
    const pag = maxPage ? [...Array(maxPage).keys()].map((i) => `<a href="?commercial=true&amp;pag=${i + 1}">${i + 1}</a>`).join('') : '';
    return `<html><body>${urls.map((u) => `<a href="${u}?utm=x#top">ad</a>`).join('\n')}
      <a href="https://www.romjob.ro/despre">despre</a><a href="https://alt-site.ro/anunt/x/abc.html">x</a>${pag}</body></html>`;
}
export function detailPage({ id, title, company = 'Clinica Test SRL', county = 'Cluj', city = 'Cluj-Napoca', jp = true,
    datePostedV = '2026-11-26T10:00:00+02:00', desc = 'Angajam asistent medical generalist cu experienta.' }) {
    const ld = jp ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'JobPosting',
        title, datePosted: datePostedV, hiringOrganization: { name: company }, description: `<p>${desc}</p>`,
        jobLocation: { address: { addressLocality: city, addressRegion: county, addressCountry: 'RO' } } })}</script>` : '';
    const lines = [title, `${county},`, city, 'Valabil din 10.12.2026 09:19', 'Numele companiei', company, 'Tip job', 'full time',
        'Descriere', desc, 'Vezi telefon', `ID anunț: ${id}`, 'Raporteaza anuntul'].filter((l) => l !== null);
    return { html: `<html><head>${ld}</head><body>...</body></html>`, lines, title };
}

// ------------------------------------------------------------------ simulator: acelasi flux ca main.js, pe un site sintetic

export function fakeSite({ med = [50, 50, 20], abroad = [50, 10], overlap = 3, pagination = true, faults = {} } = {}) {
    const pages = {};
    const ads = {};
    let n = 0;
    const mk = (cat) => {
        n++;
        const key = `key${String(n).padStart(4, '0')}`;
        const url = adUrl(cat, `anunt-${n}`, key);
        ads[url] = { id: String(1000 + n), title: cat === 'medicina-umana' ? `Asistent medical ${n}` : `Muncitor ${n}` };
        return url;
    };
    const medUrls = med.map((cnt) => [...Array(cnt)].map(() => mk('medicina-umana')));
    const abUrls = abroad.map((cnt) => [...Array(cnt)].map(() => mk('constructii')));
    if (overlap) abUrls[0].splice(0, overlap, ...medUrls[0].slice(0, overlap));
    medUrls.forEach((u, i) => { pages[`medicina-umana:${i + 1}`] = u; });
    abUrls.forEach((u, i) => { pages[`munca-in-strainatate:${i + 1}`] = u; });
    const total = { 'medicina-umana': med.length, 'munca-in-strainatate': abroad.length };
    return {
        ads,
        list(label, pageNo) {
            const f = faults[`list:${label}:${pageNo}`];
            if (f) return f;
            const urls = pages[`${label}:${pageNo}`] || [];
            return { statusCode: 200, html: listingHtml(urls, pagination ? total[label] : null) };
        },
        detail(url, count) {
            const f = faults[`detail:${count}`] || faults[`detail:${adKey(url)}`];
            if (f) return f;
            const a = ads[url];
            return { statusCode: 200, ...detailPage({ id: a.id, title: a.title }) };
        },
    };
}

/** Reproduce main.js: coada FIFO, paginile de lista in fata, oprire la limitarea accesului, reluare din stare. */
export function simulate(site, input, { resumeFrom = null, stopAfter = Infinity, dataset = [] } = {}) {
    const state = resumeFrom ? structuredClone(resumeFrom.state) : newState({ input, runId: 'SIM' });
    const handled = new Set(resumeFrom?.handled || []);
    const queue = resumeFrom ? structuredClone(resumeFrom.queue) : input.sources.map((label) => ({ uniqueKey: `list:${label}:1`, kind: 'list', label, pageNo: 1 }));
    const savedKeys = new Set(dataset.map((d) => d.adKey));
    const savedIds = new Set(dataset.map((d) => d.id));
    const add = (reqs, front) => {
        const fresh = reqs.filter((r) => !handled.has(r.uniqueKey) && !queue.some((q) => q.uniqueKey === r.uniqueKey));
        if (front) queue.unshift(...fresh); else queue.push(...fresh);
    };
    let requests = 0;
    let details = 0;
    while (queue.length && requests < stopAfter) {
        const r = queue.shift();
        handled.add(r.uniqueKey);
        requests++;
        if (r.kind === 'list') {
            const resp = site.list(r.label, r.pageNo);
            if (resp.fail) {
                onRequestFailed(state, { url: r.uniqueKey, message: resp.fail, isListing: true, label: r.label });
                if (state.stopReason) break;
                continue;
            }
            const res = onListingPage(state, { label: r.label, pageNo: r.pageNo, ...resp });
            if (state.stopReason) break;
            if (res.nextPage) add([{ uniqueKey: `list:${r.label}:${r.pageNo + 1}`, kind: 'list', label: r.label, pageNo: r.pageNo + 1 }], true);
            add(selectForDetail(state, res.newKeys, savedKeys).map((key) => ({ uniqueKey: `detail:${key}`, kind: 'detail', url: state.discovered[key].url })));
        } else {
            details++;
            const resp = site.detail(r.url, details);
            if (resp.fail) {
                onRequestFailed(state, { url: r.url, message: resp.fail, isListing: false });
            } else {
                const res = onDetailPage(state, { url: r.url, ...resp, keywords: KW, observedAt: 'T', savedKeys, savedIds });
                if (res.item) dataset.push(res.item);
            }
            if (state.stopReason) break;
        }
    }
    return { state, dataset, requests, snapshot: { state: structuredClone(state), handled: [...handled], queue: structuredClone(queue) } };
}

