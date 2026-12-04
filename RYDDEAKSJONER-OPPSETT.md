# Aktiv Supabase-kobling for Ryddeaksjoner

Kystblikk bruker Supabase-prosjektet `bbpogcxacxchpxeqywga` og Edge Function `registrer-ryddeaksjon`.

## Nettleseren

`cleanup-config.js` inneholder bare offentlig prosjektadresse og funksjonsnavn. Nettleseren:

- henter kartpunkter og tonnsummer med `GET`;
- sender PIN-en fra kodevinduet til serveren for kontroll og får en signert, tidsbegrenset registreringstillatelse;
- åpner registreringssiden som en separat side etter godkjent PIN;
- registrerer dato, sted, GPS og tonn med registreringstillatelsen;
- fjerner tillatelsen fra adresselinjen straks registreringssiden åpnes;
- lagrer ikke PIN eller ryddeaksjoner i `localStorage` eller `sessionStorage`.

## Serverfunksjonen

Kildekoden ligger i `supabase/functions/registrer-ryddeaksjon/index.ts` og bruker de eksisterende miljøvariablene:

- `KYSTBLIKK_PIN` – klubbens firesifrede PIN;
- `SUPABASE_URL` – satt av Supabase;
- `SUPABASE_SERVICE_ROLE_KEY` – satt av Supabase.

Funksjonen må ha **Verify JWT avslått**, slik den testede funksjonen allerede har. PIN og service-nøkkel skal aldri legges i GitHub.

`GET` returnerer bare ID, dato, sted, tonn og GPS-posisjon, samt årets og samlet tonn. `POST` med `mode: "authorize"` kontrollerer PIN-sperren gjennom `sjekk_pin_grense` og utsteder en HMAC-signert tillatelse som utløper etter 15 minutter. Ved registrering validerer funksjonen tillatelsen og alle feltene før den lagrer i `public.ryddeaksjoner`.

## Database

`supabase/ryddeaksjoner.sql` dokumenterer det aktive oppsettet:

- `public.ryddeaksjoner` med dato, sted, GPS og tonn;
- `public.ryddeaksjon_pin_forsok`;
- `public.sjekk_pin_grense(text, boolean)`;
- lesing og innsetting for `service_role`;
- 15 minutters sperre etter fem feilforsøk.

Den bekreftede raden for Vedavågen 6. juni 2026 på 22,5 tonn ligger i databasen og skal ikke legges inn på nytt.

## Publisering

1. Last opp alle filene i denne pakken til roten av `ronnytollaksen-hue/kystblikk`.
2. Erstatt koden i den eksisterende Supabase-funksjonen med `supabase/functions/registrer-ryddeaksjon/index.ts` og publiser samme funksjonsnavn.
3. Behold Verify JWT avslått.
4. Åpne `ryddeaksjoner.html` og kontroller at Vedavågen vises som kartpunkt og at 22,5 tonn inngår i både 2026 og totalen.

