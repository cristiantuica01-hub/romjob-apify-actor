import { Actor } from 'apify';
import { CheerioCrawler, RequestQueue, log } from 'crawlee';
import { randomUUID } from 'node:crypto';

const BASE = 'https://www.romjob.ro';
const MEDICAL_URL = `${BASE}/anunturi/locuri-de-munca/medicina-umana/?commercial=true&pagesize=50`;
const ABROAD_URL = `${BASE}/anunturi/?commercial=true&jobabroadonly=true&pagesize=50`;

const clean = (value = '') => value.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
const normalize = (value = '') => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const DEFAULT_KEYWORDS = ['medic', 'infirmi', 'kineto', 'fizioterapeut', 'physio', 'stomat', 'dentar', 'dentist', 'dental', 'farmac', 'pharmac', 'laborator', 'laborant', 'biolog', 'clinic', 'spital', 'nurse', 'nursing', 'doctor', 'healthcare', 'care assistant', 'caregiver', 'care home', 'ingrijit', 'moas', 'midwife', 'sage-femme', 'pflege', 'arzt', 'oftalmolog', 'ophthalm', 'ophtalm', 'optometrist', 'cardiolog', 'radiolog', 'psiholog', 'psychiatr', 'neurolog', 'ortodont', 'registrator medical', 'front desk clinic', 'clinic receptionist'];

function safeDescription(value) {
    // Nu colectam numere de telefon din descrieri. Pastram textul si eliminam formatele uzuale de telefon RO.
    return clean(value)
        .replace(/(?:\+40|0040|0)\s?(?:7\d{2}|2\d{2}|3\d{2})(?:[\s().-]*\d){6}/g, '[numar de telefon eliminat]')
        .replace(/\s*\n\s*/g, '\n');
}

function listingId(url) {
    const last = new URL(url).pathname.split('/').filter(Boolean).at(-1) || url;
    return last.replace(/\.html?$/i, '');
}

function uniqueCategories(existing = [], next) {
    return [...new Set([...existing, next])];
}

function nextValue(lines, labelPattern) {
    const index = lines.findIndex((line) => labelPattern.test(normalize(line)));
    if (index < 0) return null;
    for (let i = index + 1; i < Math.min(index + 5, lines.length); i++) {
        if (lines[i]) return lines[i];
    }
    return null;
}

function extractDescription(lines) {
    const start = lines.findIndex((line) => normalize(line) === 'descriere');
    if (start < 0) return null;
    const end = lines.findIndex((line, index) => index > start && /^(id anunt\b|raporteaza\b|anunturi promovate\b)/i.test(normalize(line)));
    return safeDescription(lines.slice(start + 1, end < 0 ? undefined : end).join('\n')) || null;
}

function salaryMentions(text) {
    const pattern = /(?:salari\w*|venit\w*|remuner\w*|plata|oferim|castig\w*)[^\n.!?]{0,100}(?:\d[\d.,\s]*\s?(?:lei|ron|eur|euro|€)|\d[\d.,\s]*\s?(?:net|brut))[^\n.!?]*/gi;
    return [...new Set((text.match(pattern) || []).map(clean))].slice(0, 10);
}

function medicalMatch(text, keywords) {
    const normalizedText = normalize(text);
    return keywords.filter((keyword) => {
        const term = normalize(keyword);
        return term && normalizedText.includes(term);
    });
}

function publicationDate(value) {
    const match = value?.match(/(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})/);
    return match ? `${match[3]}-${match[2]}-${match[1]}T${match[4]}:${match[5]}:00` : null;
}

function getListingLinks($) {
    const urls = new Set();
    $('a[href]').each((_, element) => {
        const raw = $(element).attr('href');
        if (!raw) return;
        try {
            const url = new URL(raw, BASE);
            if (url.hostname !== 'www.romjob.ro') return;
            if (!/\/anunt\/.*\.html?$/i.test(url.pathname)) return;
            url.search = '';
            url.hash = '';
            urls.add(url.toString());
        } catch { /* ignora linkurile nevalide */ }
    });
    return [...urls];
}

await Actor.init();

const input = await Actor.getInput() || {};
const includeMedicalCategory = input.includeMedicalCategory !== false;
const includeAbroadCategory = input.includeAbroadCategory !== false;
const maxPagesPerSource = Number.isInteger(input.maxPagesPerSource) ? input.maxPagesPerSource : 0;
const requestDelaySecs = Number.isFinite(input.requestDelaySecs) ? Math.max(0, input.requestDelaySecs) : 1;
const keywords = Array.isArray(input.medicalKeywords) && input.medicalKeywords.length ? input.medicalKeywords : DEFAULT_KEYWORDS;

const existingStatus = await Actor.getValue('COLLECTION_STATUS');
if (existingStatus?.status === 'access_limited') {
    log.warning('Accesul a fost limitat in aceasta rulare. Rezultatele existente sunt pastrate.');
    await Actor.exit();
    process.exit(0);
}
const dataset = await Actor.openDataset();
const savedIds = new Set();
const savedUrls = new Set();
for (let offset = 0; ; offset += 500) {
    const { items } = await dataset.getData({ offset, limit: 500 });
    for (const item of items) {
        if (item.id) savedIds.add(String(item.id));
        if (item.url) savedUrls.add(item.url);
    }
    if (items.length < 500) break;
}

let accessLimited = false;
let failedRequests = 0;
async function stopOnFailure({ crawler, request }, error) {
    failedRequests++;
    const reason = String(error?.message || error);
    if (/\b(401|403|429)\b|blocked|captcha/i.test(reason)) {
        accessLimited = true;
        crawler.stop();
        await Actor.setValue('COLLECTION_STATUS', { status: 'access_limited', failedRequests, reason, recordedAt: new Date().toISOString() });
        log.warning('Acces limitat de sursa. Colectarea a fost oprita si rezultatele existente au fost pastrate.');
    } else {
        log.warning(`Pagina nu a putut fi accesata: ${request.url}`);
    }
}

if (!includeMedicalCategory && !includeAbroadCategory) {
    throw new Error('Activeaza cel putin una dintre surse.');
}

const discovered = new Map();
const queueSuffix = randomUUID();
const listingQueue = await RequestQueue.open(`romjob-list-pages-${queueSuffix}`);
const seeds = [];
if (includeMedicalCategory) seeds.push({ url: MEDICAL_URL, label: 'medicina-umana' });
if (includeAbroadCategory) seeds.push({ url: ABROAD_URL, label: 'munca-in-strainatate' });

for (const seed of seeds) {
    await listingQueue.addRequest({
        url: seed.url,
        uniqueKey: `list:${seed.label}:1`,
        userData: { label: seed.label, pageNo: 1, baseUrl: seed.url },
    });
}

const listingCrawler = new CheerioCrawler({
    requestQueue: listingQueue,
    maxConcurrency: 1,
    maxRequestsPerMinute: Math.max(1, Math.floor(60 / Math.max(requestDelaySecs, 1))),
    maxRequestRetries: 0,
    useSessionPool: false,
    maxSessionRotations: 0,
    failedRequestHandler: stopOnFailure,
    requestHandlerTimeoutSecs: 60,
    async requestHandler({ request, $, enqueueLinks, log }) {
        const { label, pageNo, baseUrl } = request.userData;
        const links = getListingLinks($);
        log.info(`Pagina ${label} ${pageNo}: ${links.length} linkuri de anunturi`);

        let newLinksCount = 0;
        for (const url of links) {
            const id = listingId(url);
            const previous = discovered.get(id) || { id, url, sourceCategories: [] };
            if (!discovered.has(id)) newLinksCount++;
            previous.sourceCategories = uniqueCategories(previous.sourceCategories, label);
            discovered.set(id, previous);
        }

        const mayContinue = links.length > 0 && newLinksCount > 0 && (!maxPagesPerSource || pageNo < maxPagesPerSource);
        if (mayContinue) {
            const next = new URL(baseUrl);
            next.searchParams.set('pag', String(pageNo + 1));
            await listingQueue.addRequest({
                url: next.toString(),
                uniqueKey: `list:${label}:${pageNo + 1}`,
                userData: { label, pageNo: pageNo + 1, baseUrl },
            });
        }
    },
});

console.log(`Incep colectarea paginilor de anunturi. Surse: ${seeds.map((item) => item.label).join(', ')}`);
await listingCrawler.run();
if (accessLimited) {
    await Actor.exit();
    process.exit(0);
}
log.info(`Am gasit ${discovered.size} anunturi distincte in paginile de rezultate.`);

const detailQueue = await RequestQueue.open(`romjob-job-details-${queueSuffix}`);
const maxDetailPages = Number.isInteger(input.maxDetailPages) && input.maxDetailPages > 0 ? input.maxDetailPages : 0;
let queuedDetails = 0;
for (const item of discovered.values()) {
    if (savedUrls.has(item.url)) continue;
    if (maxDetailPages && queuedDetails >= maxDetailPages) break;
    await detailQueue.addRequest({
        url: item.url,
        uniqueKey: `detail:${item.id}`,
        userData: { id: item.id, sourceCategories: item.sourceCategories },
    });
    queuedDetails++;
}

const detailCrawler = new CheerioCrawler({
    requestQueue: detailQueue,
    maxConcurrency: 1,
    maxRequestsPerMinute: Math.max(1, Math.floor(60 / Math.max(requestDelaySecs, 1))),
    maxRequestRetries: 0,
    useSessionPool: false,
    maxSessionRotations: 0,
    failedRequestHandler: stopOnFailure,
    requestHandlerTimeoutSecs: 60,
    async requestHandler({ request, $, log }) {
        const title = clean($('h1').first().text()) || null;
        const bodyText = $('body').text().replace(/\r/g, '');
        const lines = bodyText.split('\n').map(clean).filter(Boolean);
        const text = lines.join('\n');
        const company = nextValue(lines, /^numele companiei$/);
        const jobType = nextValue(lines, /^tip job$/);
        const publishedLine = lines.find((line) => /^valabil din\b/i.test(normalize(line))) || null;
        const listingIdFromPage = text.match(/ID\s+anun[tț]:\s*(\d+)/i)?.[1] || null;
        const titleIndex = title ? lines.findIndex((line) => line === title) : -1;
        const locationLines = titleIndex >= 0
            ? lines.slice(titleIndex + 1, titleIndex + 5).filter((line) => !/^valabil din\b/i.test(normalize(line)))
            : [];
        const locationParts = locationLines.slice(0, 2).join(',').split(',').map(clean).filter(Boolean);
        const location = locationParts.join(', ') || null;
        const description = extractDescription(lines);
        const contentForClassification = `${title || ''}\n${description || ''}`;
        const medicalTermsMatched = medicalMatch(contentForClassification, keywords);
        const sourceCategories = request.userData.sourceCategories || [];
        const inMedicalCategory = new URL(request.url).pathname.includes('/medicina-umana/');
        const titleTerms = medicalMatch(title || '', keywords);
        const classification = inMedicalCategory || titleTerms.length ? 'medical' : medicalTermsMatched.length ? 'needs_review' : 'non_medical';
        // Un rezultat fara ID si titlu nu este confirmat ca anunt activ.
        if (!listingIdFromPage || !title || savedIds.has(listingIdFromPage) || savedUrls.has(request.url)) return;

        await Actor.pushData({
            source: 'romjob.ro',
            sourceCategories,
            isActive: true,
            observedAt: new Date().toISOString(),
            id: listingIdFromPage,
            url: request.url,
            title,
            company,
            companyNormalized: company ? normalize(company) : null,
            location,
            county: locationParts[0] || null,
            city: locationParts[1] || null,
            country: nextValue(lines, /^(tara|tara de destinatie)$/),
            publishedAtText: publishedLine,
            publishedAtLocal: publicationDate(publishedLine),
            jobType,
            description,
            salaryMentions: salaryMentions(description || ''),
            isMedical: classification === 'medical',
            medicalClassification: classification,
            medicalTermsMatched,
        });
        savedIds.add(listingIdFromPage);
        savedUrls.add(request.url);
        log.debug(`Salvat anuntul ${request.userData.id}`);
    },
});

log.info(`Incep extragerea detaliilor pentru ${queuedDetails} anunturi.`);
await detailCrawler.run();
if (!accessLimited) await Actor.setValue('COLLECTION_STATUS', { status: failedRequests ? 'partial' : 'completed', failedRequests, uniqueResults: savedIds.size, recordedAt: new Date().toISOString() });
log.info(`Colectarea s-a incheiat. ${savedIds.size} ID-uri unice salvate. Status: ${accessLimited ? 'access_limited' : failedRequests ? 'partial' : 'completed'}.`);

await Actor.exit();
