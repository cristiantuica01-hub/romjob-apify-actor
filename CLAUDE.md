# Context pentru Claude Code — actorul Romjob

## Pentru ce e

Actorul colectează anunțurile publice de pe romjob.ro pentru **motorul de piață Divizia Medicală** (proiectul Diviziamedicala.jobs, folderul părinte). Motorul citește rezultatele prin API-ul Apify (`../motor_piata/colectare/romjob_apify.py`), fără să pornească actorul, și le trece prin clasificare, deduplicare și registru. Regulile proiectului sunt în `../../CLAUDE.md`; au prioritate.

## Unde e codul

- `src/lib.js`: toată logica (extragere, deduplicare, raport, completitudine, date, localizare), fără dependențe.
- `src/main.js`: doar cererile (Crawlee) și stocarea (Apify).
- `test/`: teste offline (`npm test`) pe un site sintetic, plus simulatorul fluxului din `main.js`.
- `scripts/`: reprocesarea unui dataset deja colectat; rapoarte-exemplu pentru testele de contract ale motorului.
- `.actor/`: definiția actorului și inputul.
- Actor Apify: `tzuckemberg/romjob-apify-actor`. Repository: `https://github.com/cristiantuica01-hub/romjob-apify-actor`.

## Reguli

- Contractul cu motorul: câmpurile anunțului și `COLLECTION_STATUS` (README). Orice schimbare a lor se face și în `romjob_apify.py`, cu testele de contract rulate din nou.
- Nu porni actorul și nu publica (push, release, build Apify) fără acordul explicit al lui Cristian și fără buget. Excepție: cererea lui Cristian „Actualizează anunțurile Romjob” = o rulare a build-ului validat prin `../motor_piata/actualizeaza_apify.py`.
- Producția folosește un build fixat (`productie_apify.build` în `../motor_piata/config.json`); un push face doar un build `beta`, care nu ajunge în producție fără validare și promovare.
- Fără tokenuri în cod, repository, loguri sau documente.
- La 401, 403, 429 sau o pagină de verificare, colectarea se oprește. Nu ocoli protecțiile sursei. Nu colecta date de contact mascate sau care cer autentificare.
- Nicio valoare inventată: ce lipsește rămâne `null`.

## Istoric

- 10 dec 2026, v1.0.0, rularea `fecbcNZpe1sdDCgu2`, dataset `NpVjSwLKKwre3xRkv`: 404 rânduri, 214 anunțuri unice, 190 de duplicate după o reluare provocată de 145 de răspunsuri 429; statusul Apify a fost totuși SUCCEEDED.
- 11 dec 2026, v1.0.2, rularea `ctuOkgvs6lta6GOEy`, dataset `kbiawS16bGmuW4Gqp`: 3 anunțuri (test limitat).
- 11 dec 2026: validarea importului în motor (`../../07_teste/romjob_apify_validare_2026-12-11.md`); v1.0.3 scrisă și testată offline, nepublicată (`../../07_teste/romjob_actor_v103_2026-12-11.md`).
- 11 dec 2026: v1.0.3 publicată pe GitHub; în Apify versiunea 1.0 (sursa Git, eticheta `beta`, build automat la push); `latest` rămâne pe 0.0.8 (v1.0.2). Rularea limitată `PbmQH8fIpV5kXbCPA` a arătat două defecte (datePosted lipsă din cauza JSON-LD cu rânduri noi; o cerere pierdută prin `sameDomainDelaySecs`), corectate în v1.0.4. Rularea `I4CMpcs3twxmGcH6Q` (v1.0.4): 10/10 anunțuri, toate cu dată, 37 s, $0,003. Raport: `../../07_teste/romjob_productie_2026-12-11.md`. Task pregătit, nepornit: `romjob-completa-medicina-umana`.
- 11 dec 2026: în producție. Prima rulare completă `U15iSZy5FGqrTqh9g` (build 1.0.5 = v1.0.4): 135/135, 0 erori, $0,02; importată în registru (4 noi, 131 existente). Fluxul de actualizare: `../motor_piata/actualizeaza_apify.py` (pornire manuală în beta; nicio programare).
- 13 dec 2026: v1.1.0. Analiza pe datele locale: actorul (cu `commercial=true` în URL) găsea 135 de anunțuri, citirea clasică ~348 în aceeași categorie; 218 lipseau, majoritatea încă valabile (IPOTEZĂ). Filtrul devine opțional (`commercialOnly`, oprit implicit); sfârșitul listei verificat și după paginare. Producția rămâne pe build-ul 1.0.5 (v1.0.4) până la validare.
- 13 dec 2026: v1.1.0 validată și în producție (decizia lui Cristian): build 1.0.8, rularea `Kiur0PXQ6s69rtmTW` (338/338, 0 erori, 17,5 min, $0,05; 199 din cele 218 anunțuri lipsă recuperate) importată în registru; timeout-ul task-ului 2.700 s; reperul de acoperire = această rulare. Revenirea: build 1.0.5.
