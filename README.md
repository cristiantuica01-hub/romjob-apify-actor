# Romjob.ro — anunțuri de angajare (actor Apify)

Versiunea **1.1.0**. Colectează anunțurile publice active de pe romjob.ro (implicit toate anunțurile categoriei; filtrul Romjob `commercial=true` e opțional, `commercialOnly`, oprit implicit din 1.1.0), în două categorii: **Medicină umană** și filtrul **Muncă în străinătate**. Rezultatele sunt citite de motorul de piață Divizia Medicală (`motor_piata/colectare/romjob_apify.py`), care le clasifică, le deduplică și le trece în registru.

## Ce s-a schimbat în 1.0.3

- **Deduplicare**, inclusiv la reluarea rulării. Cheia e codul din URL (`adKey`), verificat și cu „ID anunț”. Starea rulării (`RUN_STATE`) și coada implicită supraviețuiesc unei migrări sau reporniri Apify: nicio pagină procesată nu se cere din nou și niciun anunț nu se salvează de două ori.
- **Raportul complet al rulării** în `COLLECTION_STATUS` (vezi mai jos).
- **Indicator explicit**: `complete: true / false`, calculat din verificări efective, nu din statusul Apify „Succeeded”.
- **Rulare incompletă** la 401, 403, 429, o pagină de verificare (inclusiv cu cod 200), o pagină de listă goală neexplicată de paginare, anunțuri fără ID sau titlu și orice limită de pagini sau de anunțuri. La o limitare a accesului colectarea se oprește imediat, fără reîncercări.
- **Datele separate**: `datePosted` (publicarea inițială, din datele structurate JobPosting), `publishedAtText` (textul afișat, „Valabil din …”) și `observedAt` (momentul colectării). O dată lipsă rămâne `null`.
- **Localizarea**, separat de categoria Romjob: `locationType` = `romania` / `strainatate` / `necunoscut`, cu dovada în `locationEvidence` (țara, titlul sau locația). `locationReview: true` marchează cazurile în care doar descrierea pomenește o țară străină.
- **Descrieri curate**: întâi descrierea din JobPosting (doar conținutul anunțului), apoi textul paginii, fără rândurile de interfață și fără „ID anunț: …”; numerele de telefon sunt eliminate. Sursa e în `descriptionSource`.
- **Ritmul**: o singură cerere odată, cel puțin 2 secunde între cereri (implicit 3).

## Câmpurile unui anunț

`source`, `actorVersion`, `sourceCategories`, `id` (ID anunț), `adKey`, `url`, `title`, `company`, `companySource` (`pagina` / `jobposting`), `companyNormalized`, `location`, `county`, `city`, `country`, `locationType`, `locationEvidence`, `locationReview`, `datePosted`, `validThrough`, `publishedAtText`, `publishedAtLocal`, `observedAt`, `jobType`, `description`, `descriptionSource`, `salaryMentions`, `isMedical`, `medicalClassification` (`medical` / `needs_review` / `non_medical`), `medicalTermsMatched`, `medicalTermsTitle`.

## Raportul (`COLLECTION_STATUS`, în Key-value store)

| Câmp | Ce spune |
|---|---|
| `status` | `completed` (doar dacă toate verificările trec), `partial` sau `access_limited` |
| `complete`, `completenessChecks` | indicatorul și fiecare verificare, cu detaliul ei |
| `sources.<categorie>` | `pagesIdentified` (din paginare, sau `null`), `pagesProcessed`, `pagesFailed`, `linksFound`, `newLinks`, `lastPageLinks`, `endReason` |
| `discovered`, `queued`, `processed`, `saved`, `alreadySaved`, `notQueuedByLimit` | anunțurile găsite, trimise la pagina de anunț, procesate, salvate, deja salvate (reluare) și necitite din cauza limitei |
| `skipped`, `skippedTotal`, `skippedNoIdOrTitle` | anunțurile sărite, pe motiv |
| `errorCounts`, `errors`, `failedRequests` | erorile, pe tip (`http_429`, `challenge`, `pagina_goala`…), plus primele 50 în detaliu |
| `stopReason`, `resumedTimes` | de ce s-a oprit colectarea; de câte ori a fost reluată rularea |

`endReason`: `last_page` (sfârșitul listei, dovedit), `max_pages`, `empty_page`, `no_new_links`, `access_limited` sau `error`. O listă e completă doar cu `last_page`. Ultima pagină e dovedită când are mai puțin de 50 de anunțuri sau când paginarea arată că am trecut de ultima pagină.

Rularea e **completă** doar dacă: nu există limitarea accesului, nu există limite de pagini sau de anunțuri, fiecare categorie se termină cu `last_page`, toate anunțurile trimise au fost procesate, niciunul nu a fost sărit, nu există erori și bilanțul se închide (salvate + deja salvate + sărite + peste limită ≥ găsite). Motorul refă aceste verificări din cifre și nu se bazează doar pe `complete`.

## Dezvoltare și teste (offline)

```bash
npm test                                   # 20 de teste, fără dependențe și fără cereri
node scripts/reproceseaza-dataset.mjs ITEMI.json [IESIRE.json]   # regulile 1.0.3 pe un dataset deja colectat
node scripts/raport-exemplu.mjs            # rapoarte reale (complet / partial) pentru testele motorului
```

Logica e în `src/lib.js` (fără dependențe); `src/main.js` face doar cererile, prin Crawlee. Testele folosesc un site Romjob sintetic (`test/simulator.js`), construit după structura pe care actorul o citește, și un simulator al fluxului din `main.js`. `main.js` se verifică efectiv abia la build-ul Apify, pentru că dependențele (Apify SDK, Crawlee) nu sunt instalate local.

## Fluxul de lucru

VS Code (dezvoltare, teste) → GitHub (`cristiantuica01-hub/romjob-apify-actor`, ramura `main`) → Apify (build din repository-ul Git) → motorul Divizia Medicală (citire prin API, fără pornirea actorului).

- Lucrul se face pe o ramură (de ex. `v1.0.3`) și intră în `main` după validare.
- În Apify, sursa actorului se setează o singură dată pe „Git repository”; fiecare build ia codul din `main`, fără arhive ZIP.
- Build-ul existent din Apify rămâne activ până când noua versiune e validată.

## Producție, versiuni noi și revenire

- **În producție** rulează un build **fixat** (numărul de build Apify), nu eticheta `beta`: `../motor_piata/config.json` → `surse.romjob.productie_apify.build` (13 dec 2026: build 1.0.8 = actorul v1.1.0, commit 3c2dbba, fără filtrul `commercial`; anterior: build 1.0.5 = v1.0.4, commit 3d6657e). Rularea și importul: `python3 actualizeaza_apify.py romjob --porneste` din `../motor_piata/` (în Claude Code: „Actualizează anunțurile Romjob”).
- **O versiune nouă:** modificarea aici, în VS Code → `npm test` → commit și push → Apify face singur un build `beta` → proba scurtă și validarea completă cu `actualizeaza_apify.py romjob --porneste --build <nr> --test-limitat` / `--fara-import` (nu importă) → promovarea în config, cu acordul lui Cristian, și `--sincronizeaza-task`.
- **Revenirea:** build-ul anterior din `productie_apify.builduri_validate` (build-urile rămân în Apify), apoi `--sincronizeaza-task`; codul, cu `git revert` (etichetele `v1.0.3`, `v1.0.4`, `v1.1.0`).
- **Dacă Romjob își schimbă site-ul:** semnalele (scădere >10%, câmpuri lipsă, pagini goale sau invalide) apar în raportul fiecărei rulări; extragerea e în `src/lib.js` (fără dependențe): se repară acolo, cu un test nou pe structura nouă.
- Detaliile: `../motor_piata/README.md`, secțiunea „romjob prin actorul Apify”.

## Reguli

Respectă termenii Romjob și rulează doar la nevoia reală de actualizare. Nu porni colectări automate sau nelimitate fără acord și buget. Nu ocoli protecțiile sursei și nu colecta date de contact mascate sau care cer autentificare. La 401, 403, 429 sau o pagină de verificare, colectarea se oprește.
