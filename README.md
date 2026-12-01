# Kystblikk – skjult statusboks ved fungerende tilkobling

## Endringen

- Den store boksen **«Sikker registrering er aktiv»** skjules når Supabase-kontrollen lykkes.
- Kontrollmeldingen skjules også mens kontrollen kjører i bakgrunnen.
- Boksen og den lille statusen i toppfeltet vises bare ved feil.
- **Resultater** flyttes automatisk opp under toppbildet fordi statusboksen ikke lenger tar plass.

## Det som ikke er endret

- Henting av ryddeaksjoner med `GET`.
- Registrering med `POST` og PIN-kode.
- Kart, kartlag, markører eller GPS-valg.
- Supabase-funksjonen eller databasen.

## Publisering

1. Last opp `ryddeaksjoner.js` til samme sted som den eksisterende filen i GitHub-prosjektet.
2. Velg å erstatte den eksisterende filen og gjør en commit.
3. Ikke gjør noen endring i Supabase.
4. Vent til GitHub Pages er ferdig og oppdater siden med `Ctrl + F5`.

`ryddeaksjoner.patch` viser den avgrensede kodeendringen for kontroll.

## Kontrollert

- JavaScript-syntaks: bestått.
- Fungerende tilkobling og bakgrunnskontroll: statusfeltene skjules.
- Feiltilkobling: feilmeldingen vises.
- Eksisterende `GET`-henting og `POST`-registrering er beholdt.
