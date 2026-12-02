# Redskapsfunn fra Supabase

Redskapsfunn bruker nå en egen offentlig lesefunksjon. Funksjonen leser med
servernøkkelen på Supabase og sender bare Karmøy Sportsdykkerklubbs kartfunn og
årstellinger til nettleseren. Ingen databasehemmelighet ligger i Kystblikk.

## Tabeller

- `fiskeridir_gear_finds`: kartpunkter, dato, redskapstype og detaljer.
- `fiskeridir_club_gear_counts`: telling per år for klubben.

## Én gangs publisering

Publiser `supabase/functions/redskapsfunn/index.ts` som Edge Function med navnet
`redskapsfunn`, og slå av JWT-kontroll for denne funksjonen. `supabase/config.toml`
inneholder riktig innstilling for Supabase CLI:

```bash
supabase functions deploy redskapsfunn --no-verify-jwt
```

Funksjonen bruker de innebygde miljøvariablene `SUPABASE_URL` og
`SUPABASE_SERVICE_ROLE_KEY`. De skal ikke kopieres til GitHub eller JavaScript.

## Kontroll etter publisering

1. Åpne `redskapsfunn.html`.
2. Kontroller at statusen viser antall funn og år.
3. Kontroller årets tall mot `fiskeridir_club_gear_counts`.
4. Velg hvert år og kontroller farger, kartpunkt og zoom.
5. Kontroller at Ryddeaksjoner fungerer uendret.
