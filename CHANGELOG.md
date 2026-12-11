# Modificări

## 1.0.4 — 11 decembrie 2026

Corecturi după prima rulare limitată pe Apify (rularea `PbmQH8fIpV5kXbCPA`, build 1.0.1 din v1.0.3):

- **Data publicării**: Romjob pune rânduri noi nescăpate în JSON-LD; `JSON.parse` respingea blocul, așa că `datePosted`, `validThrough` și descrierea din JobPosting lipseau la toate anunțurile. Acum caracterele de control din interiorul textelor se scapă înainte de citire (`escapeControlInStrings`, cu test).
- **Pauza dintre cereri**: o facem noi, înaintea fiecărei cereri. `sameDomainDelaySecs` din Crawlee punea cererea înapoi în coada Apify, unde rămânea blocată ~60 s; o cerere s-a pierdut (9 anunțuri procesate din 10 trimise, fără eroare).

## 1.0.3 — 11 decembrie 2026

- Logica mutată în `src/lib.js`, fără dependențe, cu 20 de teste offline (`npm test`).
- Deduplicare pe cheia din URL și pe „ID anunț”; starea și coada rulării se păstrează la reluare.
- Raport complet în `COLLECTION_STATUS`: pagini identificate și procesate, anunțuri găsite, unice, salvate, sărite, erori, motivul opririi pe categorie, indicatorul `complete` și verificările lui.
- Rulare incompletă la 401, 403, 429, pagină de verificare (și cu cod 200), listă goală neexplicată, anunțuri fără ID / titlu sau limite de pagini / anunțuri.
- Datele separate: `datePosted`, `publishedAtText` (+ `publishedAtLocal`), `observedAt`; plus `validThrough` când există.
- Localizarea separat de categorie: `locationType`, `locationEvidence`, `locationReview`.
- Descriere din JobPosting, apoi din pagină; fără rânduri de interfață și fără „ID anunț”.
- Compania din JobPosting când lipsește de pe pagină (`companySource`).
- Pauza implicită 3 s (minimum 2), o cerere odată, fără reîncercări; un singur crawler pe coada implicită a rulării.

## 1.0.2 — 10–11 decembrie 2026

Oprire la 401, 403, 429; `COLLECTION_STATUS`; deduplicare pe datasetul rulării; câmpuri separate pentru județ și localitate.

## 1.0.0

Prima versiune: Medicină umană și Muncă în străinătate.
