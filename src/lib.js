// Logica actorului Romjob v1.1.0, fara dependente (testabila offline cu `node --test`).
// main.js face doar cererile (Crawlee) si apeleaza functiile de aici.

export const ACTOR_VERSION = '1.1.0';
export const BASE = 'https://www.romjob.ro';
export const PAGE_SIZE = 50;
// Pana la v1.0.4 URL-urile aveau mereu filtrul Romjob commercial=true. Lista filtrata avea 135 de anunturi (11 dec 2026),
// fata de ~348 in aceeasi categorie fara filtru (citirea clasica a motorului, 7 dec). Din v1.1.0 filtrul e optional
// (commercialOnly), oprit implicit: aceeasi lista ca citirea clasica, plus pagesize.
export const SOURCES = {
    'medicina-umana': `${BASE}/anunturi/locuri-de-munca/medicina-umana/?pagesize=${PAGE_SIZE}`,
    'munca-in-strainatate': `${BASE}/anunturi/?jobabroadonly=true&pagesize=${PAGE_SIZE}`,
};

/** URL-ul paginii de lista `pageNo` a categoriei; commercialOnly adauga filtrul Romjob commercial=true. */
export function listingUrl(label, pageNo = 1, commercialOnly = false) {
    const url = new URL(SOURCES[label]);
    if (commercialOnly) url.searchParams.set('commercial', 'true');
    if (pageNo > 1) url.searchParams.set('pag', String(pageNo));
    return url.toString();
}
const MAX_ERRORS_LISTED = 50;

// ------------------------------------------------------------------ text

export const clean = (value = '') => String(value ?? '').replace(/ /g, ' ').replace(/[ \t]+/g, ' ').trim();
export const normalize = (value = '') => clean(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
export function htmlToText(html = '') {
    return String(html)
        .replace(/<\s*(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => {
            if (e[0] === '#') {
                const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
                return Number.isFinite(code) ? String.fromCodePoint(code) : m;
            }
            return ENTITIES[e.toLowerCase()] ?? m;
        });
}

// ------------------------------------------------------------------ chei si linkuri

/** Cheia stabila a anuntului: ultimul segment din URL, fara .html (aceeasi cheie ca registrul motorului). */
export function adKey(url) {
    try {
        const last = new URL(url, BASE).pathname.split('/').filter(Boolean).at(-1) || '';
        return last.replace(/\.html?$/i, '') || null;
    } catch {
        return null;
    }
}

export function canonicalUrl(raw) {
    try {
        const url = new URL(raw, BASE);
        if (url.hostname !== 'www.romjob.ro') return null;
        if (!/\/anunt\/.+\.html?$/i.test(url.pathname)) return null;
        url.search = '';
        url.hash = '';
        return url.toString();
    } catch {
        return null;
    }
}

/** Linkurile de anunturi dintr-o pagina de lista (URL canonic, fara repetari). */
export function extractListingLinks(html = '') {
    const out = new Set();
    for (const m of String(html).matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
        const url = canonicalUrl(m[1].replace(/&amp;/g, '&'));
        if (url) out.add(url);
    }
    return [...out];
}

/** Numarul celei mai mari pagini din paginare (?pag=N), sau null daca pagina nu are paginare vizibila. */
export function maxPageIdentified(html = '') {
    let max = null;
    for (const m of String(html).matchAll(/[?&](?:amp;)?pag=(\d+)/gi)) {
        const n = Number(m[1]);
        if (n > (max ?? 0)) max = n;
    }
    return max;
}

// ------------------------------------------------------------------ acces

const CHALLENGE = /just a moment|cf-chl|challenge-platform|attention required|cf-error|captcha|access denied/i;

/** Motivul pentru care raspunsul nu e o pagina valida a sursei, sau null. */
export function blockReason(statusCode, html = '') {
    if ([401, 403, 429].includes(statusCode)) return `http_${statusCode}`;
    if (statusCode === 503 && CHALLENGE.test(html)) return 'challenge';
    if (statusCode >= 200 && statusCode < 300 && CHALLENGE.test(String(html).slice(0, 5000))) return 'challenge';
    return null;
}

export const isAccessLimit = (reason) => /^(http_401|http_403|http_429|challenge)$/.test(reason || '');

// ------------------------------------------------------------------ date structurate (JobPosting)

/**
 * Romjob pune in JSON-LD rânduri noi si tab-uri nescăpate in interiorul textelor (descrierea). JSON.parse le
 * respinge; Python le accepta cu strict=False. Aici le scapam doar in interiorul sirurilor, restul ramane neatins.
 */
export function escapeControlInStrings(src = '') {
    let out = '';
    let inStr = false;
    let esc = false;
    for (const ch of String(src)) {
        if (inStr) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') inStr = false;
            else if (ch < ' ') {
                out += ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : ch === '\t' ? '\\t'
                    : `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
                continue;
            }
        } else if (ch === '"') inStr = true;
        out += ch;
    }
    return out;
}

export function parseJobPosting(html = '') {
    for (const m of String(html).matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        let data;
        try {
            data = JSON.parse(escapeControlInStrings(m[1].trim()));
        } catch {
            continue;
        }
        const nodes = [data].flat().flatMap((d) => (d && d['@graph'] ? [d, ...[d['@graph']].flat()] : [d]));
        const jp = nodes.find((n) => n && [n['@type']].flat().includes('JobPosting'));
        if (jp) return jp;
    }
    return null;
}

function jpOrganization(jp) {
    const o = jp?.hiringOrganization;
    return clean(typeof o === 'string' ? o : o?.name || '') || null;
}

function jpAddress(jp) {
    const loc = [jp?.jobLocation].flat()[0];
    const a = loc?.address;
    if (!a) return {};
    if (typeof a === 'string') return { locality: clean(a) };
    const country = typeof a.addressCountry === 'string' ? a.addressCountry : a.addressCountry?.name;
    return { locality: clean(a.addressLocality || ''), region: clean(a.addressRegion || ''), country: clean(country || '') };
}

// ------------------------------------------------------------------ date

/** 'Valabil din 10.12.2026 09:19' -> '2026-12-10T09:19:00' (ora Romaniei, fara fus). null daca nu se potriveste. */
export function parsePublishedText(value) {
    const m = String(value || '').match(/(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
    if (!m) return null;
    return `${m[3]}-${m[2]}-${m[1]}T${m[4] || '00'}:${m[5] || '00'}:00`;
}

/** datePosted din JobPosting, asa cum e dat de site (fara completari). */
export function datePosted(jp) {
    const v = clean(jp?.datePosted || '');
    return /^\d{4}-\d{2}-\d{2}/.test(v) ? v : null;
}

// ------------------------------------------------------------------ descriere

const PHONE = /(?:\+40|0040|\b0)\s?(?:7\d{2}|2\d{2}|3\d{2})(?:[\s().-]*\d){6}/g;
// randuri care tin de interfata site-ului, nu de anunt
const UI_LINE = /^(id anunt\b|raporteaza\b|anunturi promovate\b|anunturi similare\b|distribuie\b|adauga la favorite\b|salveaza anuntul\b|vezi telefon\b|arata telefon\b|trimite mesaj\b|contacteaza\b|aplica acum\b|vezi toate anunturile\b|alte anunturi\b|urmareste\b|publicat de\b|cookie)/;

export function cleanDescription(value) {
    if (!value) return null;
    const lines = htmlToText(value).replace(/\r/g, '').split('\n').map(clean);
    const kept = [];
    for (const line of lines) {
        if (!line) {
            if (kept.length && kept.at(-1) !== '') kept.push('');
            continue;
        }
        if (UI_LINE.test(normalize(line))) continue;
        kept.push(line);
    }
    const text = kept.join('\n')
        .replace(/\s*ID anun[tț]\s*:?\s*\d+\s*$/i, '') // „ID anunț: 123” lipit de ultimul rand
        .replace(PHONE, '[numar de telefon eliminat]')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return text || null;
}

// ------------------------------------------------------------------ localizare (separat de categoria Romjob)

const JUDETE = ['alba', 'arad', 'arges', 'bacau', 'bihor', 'bistrita-nasaud', 'botosani', 'braila', 'brasov', 'bucuresti',
    'buzau', 'calarasi', 'caras-severin', 'cluj', 'constanta', 'covasna', 'dambovita', 'dolj', 'galati', 'giurgiu', 'gorj',
    'harghita', 'hunedoara', 'ialomita', 'iasi', 'ilfov', 'maramures', 'mehedinti', 'mures', 'neamt', 'olt', 'prahova',
    'salaj', 'satu mare', 'sibiu', 'suceava', 'teleorman', 'timis', 'tulcea', 'valcea', 'vaslui', 'vrancea'];
const ROMANIA = new Set(['romania', 'ro', 'rou']);
// tari si orase straine, in romana, engleza, franceza, germana (forme fara diacritice)
const STRAIN = ['irlanda', 'ireland', 'elvetia', 'switzerland', 'suisse', 'schweiz', 'italia', 'italy', 'germania', 'germany',
    'deutschland', 'franta', 'france', 'belgia', 'belgium', 'belgique', 'olanda', 'netherlands', 'tarile de jos', 'austria',
    'osterreich', 'spania', 'spain', 'espana', 'anglia', 'england', 'marea britanie', 'regatul unit', 'united kingdom', 'uk',
    'scotia', 'scotland', 'danemarca', 'denmark', 'suedia', 'sweden', 'norvegia', 'norway', 'finlanda', 'finland',
    'luxemburg', 'luxembourg', 'cipru', 'cyprus', 'grecia', 'greece', 'portugalia', 'portugal', 'cehia', 'polonia', 'poland',
    'ungaria', 'hungary', 'israel', 'emiratele arabe', 'dubai', 'abu dhabi', 'arabia saudita', 'qatar', 'kuweit', 'canada',
    'sua', 'usa', 'statele unite', 'australia', 'noua zeelanda', 'malta', 'monaco', 'islanda', 'londra', 'london', 'paris',
    'marseille', 'marsilia', 'lyon', 'nisa', 'berlin', 'munchen', 'hamburg', 'viena', 'wien', 'zurich', 'geneva', 'geneve',
    'dublin', 'milano', 'torino', 'bruxelles', 'brussels', 'amsterdam', 'madrid', 'barcelona', 'lisabona', 'stockholm',
    'copenhaga', 'oslo', 'helsinki'];
const STRAIN_RX = new RegExp(`(?<![a-z0-9])(${STRAIN.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![a-z0-9])`);

function foreignIn(text) {
    return normalize(text).match(STRAIN_RX)?.[1] || null;
}

/**
 * Unde e jobul, independent de categoria Romjob in care a aparut.
 * -> { locationType: 'romania' | 'strainatate' | 'necunoscut', locationEvidence, locationReview }
 * locationReview = true cand doar descrierea pomeneste o tara straina (de verificat, nu decis).
 */
export function classifyLocation({ county, city, country, title, description }) {
    const c = normalize(country);
    if (c && !ROMANIA.has(c)) return { locationType: 'strainatate', locationEvidence: `tara: ${clean(country)}`, locationReview: false };
    const inTitle = foreignIn(title);
    if (inTitle) return { locationType: 'strainatate', locationEvidence: `titlu: ${inTitle}`, locationReview: false };
    const place = [county, city].map(normalize).filter(Boolean);
    const inPlace = place.map(foreignIn).find(Boolean);
    if (inPlace) return { locationType: 'strainatate', locationEvidence: `locatie: ${inPlace}`, locationReview: false };
    const inDesc = foreignIn(description);
    const ro = place.some((p) => p.startsWith('sector') || JUDETE.some((j) => p === j || p.startsWith(`${j} `)));
    if (ro || ROMANIA.has(c)) {
        return { locationType: 'romania', locationEvidence: ro ? `judet: ${clean(county || city)}` : `tara: ${clean(country)}`,
            locationReview: Boolean(inDesc) };
    }
    return { locationType: 'necunoscut', locationEvidence: inDesc ? `descriere: ${inDesc}` : null, locationReview: Boolean(inDesc) };
}

// ------------------------------------------------------------------ pagina de anunt

function nextValue(lines, labelPattern) {
    const index = lines.findIndex((line) => labelPattern.test(normalize(line)));
    if (index < 0) return null;
    for (let i = index + 1; i < Math.min(index + 5, lines.length); i++) {
        if (lines[i]) return lines[i];
    }
    return null;
}

function pageDescription(lines) {
    const start = lines.findIndex((line) => normalize(line) === 'descriere');
    if (start < 0) return null;
    const end = lines.findIndex((line, i) => i > start && UI_LINE.test(normalize(line)));
    return lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
}

export function salaryMentions(text) {
    const pattern = /(?:salari\w*|venit\w*|remuner\w*|plata|oferim|castig\w*)[^\n.!?]{0,100}(?:\d[\d.,\s]*\s?(?:lei|ron|eur|euro|€)|\d[\d.,\s]*\s?(?:net|brut))[^\n.!?]*/gi;
    return [...new Set((String(text || '').match(pattern) || []).map(clean))].slice(0, 10);
}

export function medicalMatch(text, keywords) {
    const t = normalize(text);
    return keywords.filter((k) => {
        const term = normalize(k);
        return term && t.includes(term);
    });
}

/**
 * O pagina de anunt -> { item } sau { skip: motiv }.
 * lines = textul paginii pe randuri (cheerio $('body').text(), ca in v1.0.2); html = sursa paginii (pentru JobPosting).
 * Nicio valoare nu se inventeaza: ce lipseste ramane null.
 */
export function parseDetail({ url, html = '', lines = [], title: h1, sourceCategories = [], keywords = [], observedAt }) {
    const jp = parseJobPosting(html);
    const title = clean(h1) || clean(jp?.title) || null;
    const text = lines.join('\n');
    const id = text.match(/ID\s+anun[tț]\s*:\s*(\d+)/i)?.[1] || null;
    if (!id || !title) return { skip: !title ? 'fara_titlu' : 'fara_id' };

    const companyPage = nextValue(lines, /^numele companiei$/);
    const company = clean(companyPage || '') || jpOrganization(jp);
    const publishedAtText = lines.find((l) => /^valabil din\b/i.test(normalize(l))) || null;
    const titleIndex = lines.findIndex((l) => l === title);
    const locationLines = titleIndex >= 0
        ? lines.slice(titleIndex + 1, titleIndex + 5).filter((l) => !/^valabil din\b/i.test(normalize(l)))
        : [];
    const parts = locationLines.slice(0, 2).join(',').split(',').map(clean).filter(Boolean);
    const addr = jpAddress(jp);
    const county = parts[0] || addr.region || null;
    const city = parts[1] || addr.locality || null;
    const country = nextValue(lines, /^(tara|tara de destinatie)$/) || addr.country || null;

    const descJp = jp?.description ? cleanDescription(jp.description) : null;
    const descPage = cleanDescription(pageDescription(lines));
    const useJp = descJp && descJp.length >= 50;
    const description = useJp ? descJp : descPage;

    const inMedicalCategory = new URL(url).pathname.includes('/medicina-umana/') || sourceCategories.includes('medicina-umana');
    const titleTerms = medicalMatch(title, keywords);
    const allTerms = medicalMatch(`${title}\n${description || ''}`, keywords);
    const medicalClassification = inMedicalCategory || titleTerms.length ? 'medical' : allTerms.length ? 'needs_review' : 'non_medical';
    const loc = classifyLocation({ county, city, country, title, description });

    return {
        item: {
            source: 'romjob.ro',
            actorVersion: ACTOR_VERSION,
            sourceCategories,
            isActive: true,
            id,
            adKey: adKey(url),
            url,
            title,
            company: company || null,
            companySource: companyPage ? 'pagina' : company ? 'jobposting' : null,
            companyNormalized: company ? normalize(company) : null,
            location: parts.join(', ') || null,
            county,
            city,
            country,
            ...loc,
            datePosted: datePosted(jp),
            validThrough: clean(jp?.validThrough || '') || null,
            publishedAtText,
            publishedAtLocal: parsePublishedText(publishedAtText),
            observedAt,
            jobType: nextValue(lines, /^tip job$/),
            description,
            descriptionSource: description ? (useJp ? 'jobposting' : 'pagina') : null,
            salaryMentions: salaryMentions(description),
            isMedical: medicalClassification === 'medical',
            medicalClassification,
            medicalTermsMatched: allTerms,
            medicalTermsTitle: titleTerms,
        },
    };
}

// ------------------------------------------------------------------ starea rularii si raportul

export function newState({ input, runId = null, startedAt = new Date().toISOString() }) {
    const sources = {};
    for (const label of input.sources) {
        sources[label] = { pagesIdentified: null, pagesProcessed: 0, pagesFailed: 0, linksFound: 0, newLinks: 0,
            lastPageNo: 0, lastPageLinks: null, endReason: null };
    }
    return {
        actorVersion: ACTOR_VERSION, runId, startedAt, finishedAt: null, resumedTimes: 0,
        input: { sources: input.sources, maxPagesPerSource: input.maxPagesPerSource, maxDetailPages: input.maxDetailPages,
            requestDelaySecs: input.requestDelaySecs, commercialOnly: Boolean(input.commercialOnly) },
        sources,
        discovered: {}, // adKey -> { url, sourceCategories }
        queued: [], // adKey-uri trimise la pagina de anunt
        notQueuedByLimit: 0,
        processed: 0,
        saved: 0,
        alreadySaved: 0, // gasite deja in dataset (reluare) sau salvate deja in aceasta rulare
        skipped: { fara_id: 0, fara_titlu: 0, pagina_invalida: 0, acces_limitat: 0, eroare: 0 },
        errorCounts: {},
        errors: [],
        stopReason: null,
    };
}

export function recordError(state, { url, type, message }) {
    state.errorCounts[type] = (state.errorCounts[type] || 0) + 1;
    if (state.errors.length < MAX_ERRORS_LISTED) state.errors.push({ url, type, message: clean(message).slice(0, 300) });
    if (isAccessLimit(type) && !state.stopReason) state.stopReason = 'access_limited';
}

/**
 * O pagina de lista -> { nextPage: bool, newKeys: [adKey...] }. Decide si motivul opririi pe categorie.
 * endReason: last_page (ultima pagina, dovedit) | max_pages | empty_page | no_new_links | access_limited | error
 */
export function onListingPage(state, { label, pageNo, statusCode, html }) {
    const src = state.sources[label];
    const block = blockReason(statusCode, html);
    if (block || statusCode < 200 || statusCode >= 300) {
        src.pagesFailed++;
        src.endReason = block && isAccessLimit(block) ? 'access_limited' : 'error';
        recordError(state, { url: `${label}#${pageNo}`, type: block || `http_${statusCode}`, message: `pagina de lista ${pageNo}` });
        return { nextPage: false, newKeys: [] };
    }
    const links = extractListingLinks(html);
    const maxPg = maxPageIdentified(html);
    if (maxPg) src.pagesIdentified = Math.max(src.pagesIdentified || 0, maxPg);
    src.pagesProcessed++;
    src.lastPageNo = pageNo;
    src.lastPageLinks = links.length;
    src.linksFound += links.length;

    const newKeys = [];
    let newForLabel = 0; // anunturi vazute pentru prima data in ACEASTA categorie (un anunt poate fi in ambele)
    for (const url of links) {
        const key = adKey(url);
        if (!key) continue;
        const prev = state.discovered[key];
        if (!prev) {
            state.discovered[key] = { url, sourceCategories: [label] };
            newKeys.push(key);
            newForLabel++;
        } else if (!prev.sourceCategories.includes(label)) {
            prev.sourceCategories.push(label);
            newForLabel++;
        }
    }
    src.newLinks += newForLabel;

    const beyondKnownEnd = src.pagesIdentified !== null && pageNo > src.pagesIdentified;
    if (links.length === 0) {
        src.endReason = pageNo > 1 && beyondKnownEnd ? 'last_page' : 'empty_page';
        if (src.endReason === 'empty_page') recordError(state, { url: `${label}#${pageNo}`, type: 'pagina_goala', message: 'pagina de lista fara anunturi' });
        return { nextPage: false, newKeys };
    }
    if (newForLabel === 0) {
        // site-ul a intors o pagina deja vazuta: sfarsit dovedit doar daca paginarea spune ca am trecut de ultima pagina
        src.endReason = beyondKnownEnd ? 'last_page' : 'no_new_links';
        return { nextPage: false, newKeys };
    }
    // o pagina cu mai putin de PAGE_SIZE anunturi e ultima, doar daca paginarea nu arata pagini dupa ea
    // (daca site-ul ar ignora pagesize, lista nu se mai opreste dupa prima pagina)
    if (links.length < PAGE_SIZE && !(src.pagesIdentified && pageNo < src.pagesIdentified)) {
        src.endReason = 'last_page';
        return { nextPage: false, newKeys };
    }
    if (state.input.maxPagesPerSource && pageNo >= state.input.maxPagesPerSource) {
        src.endReason = 'max_pages';
        return { nextPage: false, newKeys };
    }
    return { nextPage: true, newKeys };
}

/** Ce pagini de anunt se cer: cele noi, nesalvate deja, in limita maxDetailPages. */
export function selectForDetail(state, keys, savedKeys) {
    const out = [];
    for (const key of keys) {
        if (savedKeys.has(key)) {
            state.alreadySaved++;
            continue;
        }
        if (state.input.maxDetailPages && state.queued.length >= state.input.maxDetailPages) {
            state.notQueuedByLimit++;
            continue;
        }
        state.queued.push(key);
        out.push(key);
    }
    return out;
}

/** O pagina de anunt -> { item } (de salvat) sau nimic. Deduplicare pe adKey si pe ID. */
export function onDetailPage(state, { url, statusCode, html, lines, title, keywords, observedAt, savedKeys, savedIds }) {
    state.processed++;
    const block = blockReason(statusCode, html);
    if (block || statusCode < 200 || statusCode >= 300) {
        const type = block || `http_${statusCode}`;
        state.skipped[isAccessLimit(type) ? 'acces_limitat' : 'pagina_invalida']++;
        recordError(state, { url, type, message: 'pagina de anunt' });
        return {};
    }
    const key = adKey(url);
    const sourceCategories = state.discovered[key]?.sourceCategories || [];
    const res = parseDetail({ url, html, lines, title, sourceCategories, keywords, observedAt });
    if (res.skip) {
        state.skipped[res.skip]++;
        recordError(state, { url, type: res.skip, message: 'pagina de anunt fara ID sau titlu' });
        return {};
    }
    if (savedKeys.has(key) || savedIds.has(res.item.id)) {
        state.alreadySaved++;
        return {};
    }
    savedKeys.add(key);
    savedIds.add(res.item.id);
    state.saved++;
    return { item: res.item };
}

export function onRequestFailed(state, { url, message, isListing, label }) {
    const code = String(message).match(/\b(401|403|429|5\d\d)\b/)?.[1];
    const type = code ? `http_${code}` : /captcha|blocked|challenge/i.test(message) ? 'challenge' : 'eroare_retea';
    recordError(state, { url, type, message });
    if (isListing && label && state.sources[label]) {
        state.sources[label].pagesFailed++;
        state.sources[label].endReason = isAccessLimit(type) ? 'access_limited' : 'error';
    } else {
        state.processed++;
        state.skipped[isAccessLimit(type) ? 'acces_limitat' : 'eroare']++;
    }
}

/**
 * Verificarile efective de completitudine. -> { complete, status, checks: [{check, ok, detail}] }.
 * status: completed (toate verificarile trec) | access_limited | partial.
 */
export function evaluate(state) {
    const checks = [];
    const add = (check, ok, detail) => checks.push({ check, ok: Boolean(ok), detail });
    const errTotal = Object.values(state.errorCounts).reduce((a, b) => a + b, 0);
    const skippedTotal = Object.values(state.skipped).reduce((a, b) => a + b, 0);
    const discovered = Object.keys(state.discovered).length;

    add('fara_limitarea_accesului', state.stopReason !== 'access_limited',
        state.stopReason === 'access_limited' ? 'sursa a limitat accesul (401/403/429/verificare)' : 'nicio limitare');
    add('fara_limita_de_pagini', !state.input.maxPagesPerSource, `maxPagesPerSource = ${state.input.maxPagesPerSource}`);
    add('fara_limita_de_anunturi', !state.input.maxDetailPages && state.notQueuedByLimit === 0,
        `maxDetailPages = ${state.input.maxDetailPages}, necitite din cauza limitei: ${state.notQueuedByLimit}`);
    for (const [label, s] of Object.entries(state.sources)) {
        add(`lista_completa:${label}`, s.endReason === 'last_page' && s.pagesFailed === 0,
            `motivul opririi: ${s.endReason}; pagini procesate ${s.pagesProcessed}, identificate ${s.pagesIdentified ?? 'necunoscut'}, esuate ${s.pagesFailed}`);
    }
    add('anunturi_gasite', discovered > 0, `${discovered} anunturi unice gasite`);
    add('toate_anunturile_procesate', state.processed === state.queued.length,
        `${state.processed} procesate din ${state.queued.length} trimise la pagina de anunt`);
    add('niciun_anunt_sarit', skippedTotal === 0, JSON.stringify(state.skipped));
    add('bilant_anunturi', state.saved + state.alreadySaved + skippedTotal + state.notQueuedByLimit >= discovered,
        `salvate ${state.saved} + deja salvate ${state.alreadySaved} + sarite ${skippedTotal} + peste limita ${state.notQueuedByLimit} fata de ${discovered} gasite`);
    add('fara_erori', errTotal === 0, errTotal ? JSON.stringify(state.errorCounts) : 'nicio eroare');

    const complete = checks.every((c) => c.ok);
    const status = complete ? 'completed' : state.stopReason === 'access_limited' ? 'access_limited' : 'partial';
    return { complete, status, checks };
}

/** Raportul scris in COLLECTION_STATUS (compatibil cu v1.0.2: status, failedRequests, uniqueResults). */
export function buildReport(state, finishedAt = new Date().toISOString()) {
    const ev = evaluate(state);
    const skippedTotal = Object.values(state.skipped).reduce((a, b) => a + b, 0);
    return {
        status: ev.status,
        complete: ev.complete,
        completenessChecks: ev.checks,
        actorVersion: state.actorVersion,
        runId: state.runId,
        startedAt: state.startedAt,
        finishedAt,
        resumedTimes: state.resumedTimes,
        input: state.input,
        sources: state.sources,
        discovered: Object.keys(state.discovered).length,
        queued: state.queued.length,
        processed: state.processed,
        saved: state.saved,
        alreadySaved: state.alreadySaved,
        notQueuedByLimit: state.notQueuedByLimit,
        skipped: state.skipped,
        skippedTotal,
        skippedNoIdOrTitle: state.skipped.fara_id + state.skipped.fara_titlu,
        errorCounts: state.errorCounts,
        errors: state.errors,
        stopReason: state.stopReason,
        failedRequests: Object.values(state.errorCounts).reduce((a, b) => a + b, 0),
        uniqueResults: state.saved + state.alreadySaved,
        recordedAt: finishedAt,
    };
}
