# Modificări

## 1.0.3 — 11 decembrie 2026 (nepublicată; în validare)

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
