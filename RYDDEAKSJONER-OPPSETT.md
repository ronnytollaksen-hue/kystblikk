# Sikker PIN og sentral lagring for Ryddeaksjoner

Kystblikk publiseres på GitHub Pages. En statisk nettside kan ikke skjule en PIN-kode. Derfor er **Ryddeaksjoner** laget med:

- offentlig statistikk og et offentlig kart med dato, sted, tonn og GPS-punkt;
- sentral PostgreSQL-database i Supabase;
- Supabase Edge Function som kontrollerer PIN på serveren;
- maksimalt fem feil forsøk per klient i et 15-minutters vindu;
- 15 minutters serverside-sperre etter fem feil;
- hash av klientadressen med en hemmelig pepper, slik at rå IP ikke lagres;
- eksakt tillatt nettstedsopprinnelse (CORS);
- ingen PIN eller `service_role`-nøkkel i JavaScript, GitHub eller nettleserlagring.

Siden leveres med `enabled: false`. Registrering er låst til oppsettet og alle testene nedenfor er fullført.

## 1. Opprett databasen

1. Opprett et Supabase-prosjekt for Kystblikk.
2. Åpne SQL Editor og kjør `supabase/cleanup_actions.sql`.
3. Kontroller at Row Level Security er aktiv på `cleanup_actions` og `cleanup_pin_attempts`.
4. Kontroller at `anon` og `authenticated` ikke kan lese eller skrive råtabellene.
5. Kontroller at `cleanup_public_summary()` kan kalles med publishable/anon key og bare returnerer årets og alle års tonn.
6. Kontroller at `cleanup_public_actions()` bare returnerer ID, dato, sted, tonn, breddegrad og lengdegrad for kartet. Direkte tabelltilgang skal fortsatt avvises.

## 2. Velg og lagre PIN sikkert

Velg klubbens faktiske firesifrede PIN. En kode som nevnes i planlegging eller dokumentasjon er bare et eksempel og skal ikke automatisk brukes som hemmelig kode.

Legg følgende som **Edge Function Secrets** i Supabase-dashboardet:

- `CLEANUP_PIN`: klubbens faktiske firesifrede PIN;
- `PIN_PEPPER`: en tilfeldig hemmelig streng på minst 24 tegn;
- `ALLOWED_ORIGIN`: den eksakte publiserte opprinnelsen, for eksempel `https://brukernavn.github.io` eller klubbens egendefinerte domene.

`SUPABASE_URL` og `SUPABASE_SERVICE_ROLE_KEY` finnes normalt allerede i Edge Function-miljøet. **Ikke kopier noen av disse hemmelighetene til GitHub.**

## 3. Publiser serverfunksjonen

Publiser `supabase/functions/register-cleanup-action/index.ts` som funksjonen:

```text
register-cleanup-action
```

Funksjonen:

1. godtar bare forespørsler fra `ALLOWED_ORIGIN`;
2. kontrollerer aktiv forsøkssperre før PIN;
3. sammenligner PIN med konstant tidsbruk;
4. registrerer feil forsøk atomisk i databasen;
5. sletter feiltelleren etter riktig PIN;
6. validerer dato, sted, tonn og GPS-koordinater på serveren;
7. lagrer aksjonen med `service_role`, som aldri sendes til nettleseren.

## 4. Konfigurer den offentlige klienten

Kopier prosjektets URL og **publishable/anon key** til `cleanup-config.js`, og la først `enabled` stå som `false`:

```js
window.KYSTBLIKK_CLEANUP_CONFIG = Object.freeze({
  enabled: false,
  supabaseUrl: 'https://PROSJEKT.supabase.co',
  supabaseAnonKey: 'PUBLISHABLE_ELLER_ANON_KEY',
  functionName: 'register-cleanup-action'
});
```

Publishable/anon key er laget for nettleserbruk. Sikkerheten avhenger av RLS og Edge Function. PIN og `service_role` skal aldri stå i denne filen.

## 5. Påkrevd test før aktivering

Kjør testene på en testgren eller testadresse:

1. Åpne `ryddeaksjoner.html`.
   - Årets og alle års tonn skal lastes uten PIN.
   - Kartet skal vise dato, sted, tonn og GPS-punkt uten PIN.
   - Direkte tabelltilgang og interne metadata skal ikke være offentlig lesbare.
2. Forsøk direkte REST-lesing og -skriving mot `cleanup_actions` med anon key.
   - Begge skal avvises.
3. Registrer med feil PIN fire ganger.
   - Ingen aksjon skal lagres.
4. Registrer med feil PIN femte gang.
   - Serveren skal svare HTTP 429 og `Retry-After`.
5. Forsøk riktig PIN mens sperren er aktiv.
   - Registrering skal fortsatt avvises til sperretiden er utløpt.
6. Etter sperretiden: registrer én testaksjon med riktig PIN, dato, sted, tonn og et valgt GPS-punkt.
   - Raden skal lagres sentralt.
   - PIN skal ikke finnes i raden, nettleserlagring, nettverkslogger på klienten etter forespørselen eller kildekoden.
7. Kontroller at årets og alle års tonn oppdateres riktig, og at den lagrede aksjonen straks vises i kartet.
8. Send forespørsel fra en annen Origin.
   - Serverfunksjonen skal avvise den.
9. Kjør `python -m pytest -q` i Kystblikk-pakken.

Først når alle punktene består, endres `enabled` til `true` og testdata slettes.

## Status i denne pakken

- Mobilskjema for PIN, dato, sted, tonn og GPS-punkt er implementert.
- Kartet bruker samme sjøkart, flyfoto, dybdekoter, sjømerker, musezoom og berøringszoom som Redskapsfunn.
- Offentlig sumfunksjon, sentral tabell, serverside PIN-kontroll og forsøkssperre er implementert.
- Supabase sin offisielle dokumentasjon for Edge Function-hemmeligheter, sikkerhet og CORS er kontrollert.
- Ingen Supabase-prosjektadresse, ekte PIN eller hemmeligheter var tilgjengelige i arbeidsmiljøet. Derfor er en ekte database-/PIN-test ikke gjennomført, og funksjonen er med vilje **ikke aktivert**.
