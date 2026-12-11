# Context pentru Claude Code

## Obiectiv

Zebra People foloseste date despre anunturile de angajare medicale din Romania si strainatate pentru analiza pietei. Actorul Romjob exista deja in Apify si ruleaza versiunea 1.0.2. Nu este necesara reconstruirea lui.

## Proiectul existent

- `src/main.js`: codul actorului.
- `.actor/INPUT_SCHEMA.json`: configuratia inputului.
- `.actor/actor.json`: definitia actorului Apify.
- `package.json` si `Dockerfile`: dependinte si build.
- Actor Apify: `tzuckemberg/romjob-apify-actor`.
- Repository: `https://github.com/cristiantuica01-hub/romjob-apify-actor`.
- Repository-ul contine in prezent README si arhive de release. Scrierea automata prin integrarea ChatGPT a fost respinsa cu HTTP 403; nu modifica permisiunile fara aprobare.
- Sursa din Apify este arhiva `romjob-apify-actor-v1.0.2.zip` atasata release-ului GitHub `v1.0.0`.

## Validare din 11 decembrie 2026

- Versiunea 1.0.2 a trecut build-ul si testul de baza.
- Rulare `ctuOkgvs6lta6GOEy`, dataset `kbiawS16bGmuW4Gqp`.
- 50 de anunturi identificate intr-o pagina, 3 extrase, 3 ID-uri unice, 0 cereri esuate, 6 secunde, cost raportat 0.001 USD.
- Campuri verificate: companie, companie normalizata, locatie, judet, localitate, data publicarii, clasificare medicala si ID. Tara a ramas null pentru cele trei anunturi.
- Rularea de test anterioara `fecbcNZpe1sdDCgu2`, dataset `NpVjSwLKKwre3xRkv`: 404 randuri, dintre care 214 ID-uri distincte. Au aparut raspunsuri HTTP 429 de la sursa, iar reluarea a produs duplicate.
- In 1.0.2, actorul opreste colectarea la limitarea accesului, pastreaza rezultatele existente si inregistreaza statusul `COLLECTION_STATUS`. Aceasta ramura si deduplicarea la reluare nu au fost inca validate live.

## Urmatoarea etapa

1. Inspecteaza codul local si identifica aplicatia medicala in care vor fi folosite rezultatele. Nu presupune o structura a acestei aplicatii.
2. Pregateste integrarea pentru citirea dataseturilor deja produse in Apify si importul intr-o baza de date locala. Foloseste API-ul oficial Apify si autentificare configurata de utilizator. Nu include tokenuri in cod, repository, loguri sau acest document.
3. Pastreaza ID-ul anuntului ca identificator unic. Standardizeaza compania, data, locatia si clasificarea si defineste o metoda de revizuire a rezultatelor `needs_review`.
4. Valideaza importul pe dataseturile existente, fara noi cereri catre Romjob. Orice colectare suplimentara trebuie sa respecte accesul si limitele aprobate de Romjob. La 401, 403, 429 sau alte restrictii de acces, opreste colectarea.
5. Pentru publicare, foloseste workflow-ul GitHub normal, cu permisiuni de scriere acordate de utilizator. Pastreaza build-ul existent din Apify pana cand noua versiune este validata.

Nu porni colectari automate sau nelimitate si nu modifica mecanismele de protectie ale sursei. Nu colecta date de contact mascate sau care necesita autentificare.
