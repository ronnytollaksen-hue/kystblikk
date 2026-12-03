# Synkronisering av Mine steder

Kystblikk bruker Supabase Auth for Facebook-innlogging. `mine-steder-sync.js` bruker den samme innloggede brukeren for å lese og lagre steder i `public.saved_places`.

## Databasetabell

Kjør `sql/006_saved_places.sql` én gang i Supabase SQL Editor for Kystblikk-prosjektet. Tabellen bruker Row Level Security. En bruker kan bare lese, legge til, endre og slette rader der `user_id` er deres egen Auth-ID. Sletting av Auth-kontoen sletter radene automatisk.

## Publisering

1. Kjør SQL-filen i Supabase-prosjektet `bbpogcxacxchpxeqywga`.
2. Publiser nettsidefilene fra branchen til GitHub Pages.
3. Logg inn på hver enhet med samme Facebook-konto. Mine steder hentes fra profilen.

## Migrering og lokal lagring

Eksisterende steder fra `kystblikk-places-v1` kopieres til kontoen første gang brukeren logger inn. Deretter fungerer nettleserlagringen som hurtigbuffer. Når brukeren logger ut, tømmes den konto-koblede hurtigbufferen på enheten. Innloggede data slettes fra databasen når kontoen slettes.

Når brukeren ikke er innlogget, nye steder lagres lokalt på enheten. Disse stedene kan kopieres til den innloggede kontoen ved neste innlogging.
