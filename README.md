# Romjob.ro job listings actor

## Versiunea 1.0.2

- Deduplicare pe ID si URL pe baza rezultatelor deja salvate in datasetul rularii.
- Clasificare medicala: medical, needs_review, non_medical. Categoria din URL si titlul conteaza ca semnal principal; potrivirile doar in descriere necesita verificare.
- Locatie fara virgule duble, campuri separate pentru judet si localitate, data publicarii in format local ISO si nume de companie normalizat.
- La refuz de acces sau HTTP 429, actorul opreste colectarea fara reincercari si pastreaza datele existente. Statusul este in cheia COLLECTION_STATUS din Key-value store. O rulare marcata access_limited nu poate fi reluata automat.
- Pentru colectare completa, obtine accesul autorizat si limitele acceptate de sursa inainte de a extinde volumul.

Actorul colecteaza anunturi publice de angajare din doua surse:

- categoria Medicina umana
- filtrul Munca in strainatate

Implicit, actorul foloseste filtrul Companii. Anunturile persoanelor care isi cauta de lucru nu sunt incluse.

Pentru fiecare anunt, actorul incearca sa salveze titlul, compania, locatia, data afisata de site, tipul jobului, descrierea, mentiunile salariale, URL-ul si categoria sursa. Anunturile din strainatate sunt marcate ca medicale cand titlul sau descrierea contine unul dintre termenii medicali configurati. Anunturile din categoria Medicina umana sunt marcate automat ca medicale.

Actorul deduplica anunturile dupa identificatorul din URL si elimina formatele uzuale de numar de telefon din descriere. Nu acceseaza date de contact care necesita autentificare.

## Rulare locala

Necesita Node.js 20 sau mai nou.

```bash
npm install
npm start
```

Actorul foloseste inputul din Apify. Pentru o rulare scurta de verificare, seteaza `maxPagesPerSource` la `1`. Pentru colectarea completa, lasa-l la `0`.

## Publicare in Apify

Importa folderul actorului ca proiect in Apify, apoi ruleaza actorul. Pentru o colectare completa, actorul parcurge toate paginile active, cu o pauza intre cereri. Daca Romjob schimba structura paginilor sau limiteaza accesul automat, selectorii si ritmul de colectare pot necesita ajustari.

Respecta termenii Romjob si limiteaza frecventa rularilor la nevoia reala de actualizare.
