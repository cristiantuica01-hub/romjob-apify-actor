// Actorul Romjob v1.1.0. Doar cererile si stocarea; toate deciziile sunt in lib.js (testate offline).
import { Actor } from 'apify';
import { CheerioCrawler, log, sleep } from 'crawlee';
import {
    ACTOR_VERSION, adKey, buildReport, clean, newState, onDetailPage, onListingPage, onRequestFailed,
    listingUrl, selectForDetail,
} from './lib.js';

const DEFAULT_KEYWORDS = ['medic', 'infirmi', 'kineto', 'fizioterapeut', 'physio', 'stomat', 'dentar', 'dentist', 'dental',
    'farmac', 'pharmac', 'laborator', 'laborant', 'biolog', 'clinic', 'spital', 'nurse', 'nursing', 'doctor', 'healthcare',
    'care assistant', 'caregiver', 'care home', 'ingrijit', 'moas', 'midwife', 'sage-femme', 'pflege', 'arzt', 'oftalmolog',
    'ophthalm', 'ophtalm', 'optometrist', 'cardiolog', 'radiolog', 'psiholog', 'psychiatr', 'neurolog', 'ortodont', 'audiolog',
    'registrator medical', 'front desk clinic', 'clinic receptionist'];

await Actor.init();

const raw = (await Actor.getInput()) || {};
const sources = [];
if (raw.includeMedicalCategory !== false) sources.push('medicina-umana');
if (raw.includeAbroadCategory !== false) sources.push('munca-in-strainatate');
if (!sources.length) throw new Error('Activeaza cel putin una dintre categorii.');
const input = {
    sources,
    maxPagesPerSource: Number.isInteger(raw.maxPagesPerSource) && raw.maxPagesPerSource > 0 ? raw.maxPagesPerSource : 0,
    maxDetailPages: Number.isInteger(raw.maxDetailPages) && raw.maxDetailPages > 0 ? raw.maxDetailPages : 0,
    // ritmul: minimum 2 secunde intre cereri, o singura cerere odata
    requestDelaySecs: Math.max(2, Number.isFinite(raw.requestDelaySecs) ? raw.requestDelaySecs : 3),
    commercialOnly: raw.commercialOnly === true, // filtrul Romjob commercial=true; oprit implicit din v1.1.0
};
const keywords = Array.isArray(raw.medicalKeywords) && raw.medicalKeywords.length ? raw.medicalKeywords : DEFAULT_KEYWORDS;
const { actorRunId } = Actor.getEnv();

// Reluare (migrare / repornire Apify): starea si coada implicita a rularii se pastreaza; nimic nu se cere de doua ori.
let state = await Actor.getValue('RUN_STATE');
if (state && state.actorVersion === ACTOR_VERSION) {
    state.resumedTimes = (state.resumedTimes || 0) + 1;
    log.warning(`Rulare reluata (de ${state.resumedTimes} ori). Continui din starea salvata.`);
} else {
    state = newState({ input, runId: actorRunId });
}
const persist = () => Actor.setValue('RUN_STATE', state);
Actor.on('persistState', persist);
Actor.on('migrating', persist);

// Deduplicare: anunturile deja salvate in datasetul rularii (dupa cheia din URL si dupa ID).
const dataset = await Actor.openDataset();
const savedKeys = new Set();
const savedIds = new Set();
for (let offset = 0; ; offset += 1000) {
    const { items } = await dataset.getData({ offset, limit: 1000 });
    for (const it of items) {
        const key = it.adKey || adKey(it.url);
        if (key) savedKeys.add(key);
        if (it.id) savedIds.add(String(it.id));
    }
    if (items.length < 1000) break;
}

async function finish() {
    const report = buildReport(state);
    await Actor.setValue('COLLECTION_STATUS', report);
    await persist();
    const msg = `${report.complete ? 'COMPLETA' : report.status === 'access_limited' ? 'ACCES LIMITAT' : 'PARTIALA'}: `
        + `${report.discovered} gasite, ${report.saved} salvate, ${report.alreadySaved} deja salvate, `
        + `${report.skippedTotal} sarite, ${report.failedRequests} erori`;
    log.info(`Colectarea s-a incheiat. ${msg}`);
    for (const c of report.completenessChecks.filter((x) => !x.ok)) log.warning(`Verificare nereusita: ${c.check} (${c.detail})`);
    await Actor.exit({ statusMessage: msg });
}

if (state.stopReason === 'access_limited') {
    log.warning('Sursa a limitat accesul in aceasta rulare. Nu se mai trimit cereri; raportul ramane partial.');
    await finish();
}

let lastRequestAt = 0;
const crawler = new CheerioCrawler({
    maxConcurrency: 1,
    maxRequestsPerMinute: Math.max(1, Math.floor(60 / input.requestDelaySecs)),
    // pauza o facem noi, inainte de fiecare cerere (o cerere odata). sameDomainDelaySecs din Crawlee punea cererea
    // inapoi in coada Apify, unde ramanea blocata ~60 s si, la final, una s-a pierdut (rularea din 11 dec, 9 din 10).
    preNavigationHooks: [async () => {
        const wait = lastRequestAt + input.requestDelaySecs * 1000 - Date.now();
        if (wait > 0) await sleep(wait);
        lastRequestAt = Date.now();
    }],
    maxRequestRetries: 0, // nicio reincercare: un refuz al sursei opreste colectarea
    useSessionPool: false,
    requestHandlerTimeoutSecs: 60,
    async requestHandler({ request, response, body, $, crawler: c }) {
        const statusCode = response?.statusCode ?? 0;
        const html = body ? body.toString() : '';
        const { kind, label, pageNo } = request.userData;
        if (kind === 'list') {
            const res = onListingPage(state, { label, pageNo, statusCode, html });
            const s = state.sources[label];
            log.info(`Lista ${label}, pagina ${pageNo}: ${s.lastPageLinks ?? 0} linkuri, ${res.newKeys.length} anunturi noi`
                + `${s.endReason ? `; oprire: ${s.endReason}` : ''}`);
            if (state.stopReason) {
                await c.stop();
                return;
            }
            if (res.nextPage) {
                await c.addRequests([{ url: listingUrl(label, pageNo + 1, state.input.commercialOnly), uniqueKey: `list:${label}:${pageNo + 1}`,
                    userData: { kind: 'list', label, pageNo: pageNo + 1 } }], { forefront: true });
            }
            const toFetch = selectForDetail(state, res.newKeys, savedKeys);
            if (toFetch.length) {
                await c.addRequests(toFetch.map((key) => ({ url: state.discovered[key].url, uniqueKey: `detail:${key}`,
                    userData: { kind: 'detail' } })));
            }
            return;
        }
        const lines = $ ? $('body').text().replace(/\r/g, '').split('\n').map(clean).filter(Boolean) : [];
        const title = $ ? clean($('h1').first().text()) : null;
        const res = onDetailPage(state, { url: request.url, statusCode, html, lines, title, keywords,
            observedAt: new Date().toISOString(), savedKeys, savedIds });
        if (res.item) await Actor.pushData(res.item);
        if (state.stopReason) await c.stop();
    },
    async failedRequestHandler({ request, crawler: c }, error) {
        const { kind, label } = request.userData;
        onRequestFailed(state, { url: request.url, message: String(error?.message || error), isListing: kind === 'list', label });
        log.warning(`Cerere esuata (${kind}): ${request.url}`);
        if (state.stopReason) await c.stop();
    },
});

log.info(`Romjob v${ACTOR_VERSION}. Categorii: ${sources.join(', ')}; pagini max ${input.maxPagesPerSource || 'toate'}, `
    + `anunturi max ${input.maxDetailPages || 'toate'}, pauza ${input.requestDelaySecs}s, `
    + `filtrul commercial ${state.input.commercialOnly ? 'pornit' : 'oprit'}.`);
await crawler.addRequests(sources.map((label) => ({ url: listingUrl(label, 1, state.input.commercialOnly), uniqueKey: `list:${label}:1`,
    userData: { kind: 'list', label, pageNo: 1 } })));
await crawler.run();
await finish();
