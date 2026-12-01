Kystblikk – Mine steder som lokasjonsvalg i Dykk
=================================================

Dette er endret
- Når du trykker «Velg lokasjon» på Dykk-siden, vises lagrede steder fra «Mine steder» øverst i vinduet.
- Valgt sted flytter kartet, fyller inn navn og GPS-koordinater og kan brukes direkte for vær- og sjøprognosen.
- Ugyldige lagrede koordinater blir filtrert bort.
- Hvis ingen steder er lagret, vises en tydelig lenke til «Mine steder».
- Løsningen er tilpasset både PC og mobil.

Publisering på GitHub
1. Pakk ut ZIP-filen.
2. Last opp disse tre filene til roten av GitHub-prosjektet og erstatt eksisterende filer:
   - index.html
   - dashboard.js
   - styles.css
3. Legg alle tre filene i samme commit.
4. Supabase skal ikke endres.

Kontroll etter publisering
1. Åpne «Mine steder» og kontroller at minst ett sted er lagret.
2. Åpne «Dykk» og trykk «Velg lokasjon».
3. Velg stedet under «Mine steder».
4. Kontroller at navn og GPS-punkt oppdateres før du trykker «Bruk valgt sted».

Testet
- Hele den automatiske testsamlingen er kjørt: 101 tester bestått.
