# Kystblikk - release notes

## Resultat

- 213 unike KSDK-funn i 2026.
- 852 Tableau-rader er samlet på unik ID; 639 gjentatte målerader er fjernet fra opptellingen.
- Fordeling: 84 store teiner, 73 små teiner, 31 ruser, 22 garn og 3 andre redskap.
- Kartpunktene har funndato, redskapstype, dybde og bunnforhold.
- Hovedsiden viser bare årets total.
- Daglig GitHub Actions-jobb er klar.

## Automatisk Tableau-oppdatering

Jobben kan hente en stabil CSV-adresse fra repository variable `KYSTBLIKK_TABLEAU_CSV_URL`. Den midlertidige `vizql`-adressen er ikke brukt fordi den er knyttet til en Tableau-økt. Inntil en stabil eksportadresse er bekreftet, bruker jobben den kontrollerte CSV-en i pakken og beskytter eksisterende data mot å bli erstattet med null funn.

## Publisering

Pakken er klar til å legges i roten av `ronnytollaksen-hue/kystblikk`. Repositoryet kunne ikke åpnes eller klones fra arbeidsmiljøet i denne kjøringen, så filene er ikke pushet direkte.
