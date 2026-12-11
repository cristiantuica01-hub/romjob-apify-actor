// Rapoarte COLLECTION_STATUS reale (produse de lib.js pe site-ul sintetic), pentru testele de contract ale motorului.
// Folosire: node scripts/raport-exemplu.mjs > rapoarte.json
import { buildReport } from '../src/lib.js';
import { FULL, fakeSite, simulate } from '../test/simulator.js';

const out = {
    complet: buildReport(simulate(fakeSite(), FULL).state),
    acces_limitat: buildReport(simulate(fakeSite({ faults: { 'detail:10': { statusCode: 429, html: '' } } }), FULL).state),
    pagina_goala: buildReport(simulate(fakeSite({ faults: { 'list:medicina-umana:2': { statusCode: 200, html: '<html></html>' } } }), FULL).state),
    limitat: buildReport(simulate(fakeSite(), { ...FULL, maxPagesPerSource: 1 }).state),
};
process.stdout.write(JSON.stringify(out, null, 1));
