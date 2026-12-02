# Oppdatering: detaljvisning på Dykk

## Dette er nytt

- Trykk på **Vær**, **Vind**, **Bølger**, **Havstrøm**, **Sjøtemperatur** eller **Tidevann**.
- Flisene åpnes direkte uten ekstra «Se graf» eller «Se detaljer»-tekst, slik at mobilvisningen blir ryddigere.
- Velg graf for **Neste 48 timer** eller **Neste 7 døgn**.
- Vind viser middelvind, vindkast og hvordan retningen endrer seg gjennom perioden.
- Hver tidsboks holder `m/s` direkte etter verdien for både middelvind og vindkast, med ryddig avstand på PC og mobil.
- Bølgevisningen har tidsbokser med klokkeslett, retningspil, himmelretning, bølgehøyde i meter og periode i sekunder der data finnes.
- Havstrøm viser styrke i **knop** og retningspiler langs tidsaksen.
- Havstrømkortene holder verdien og `kn` samlet på samme linje, uten sammenklemt etikett eller overlapp.
- Alle tidsboksene for vind, bølger og havstrøm bruker samme responsive rutenett, typografi og plassering av klokkeslett, pil, himmelretning, etikett, verdi og enhet.
- Vær viser symbol og tekst, lufttemperatur, nedbør i millimeter per prognosetime og temperaturutvikling når timeprognosen finnes.
- Sjøtemperatur viser °C, valgt tidspunkt, kilde og bare de tidsserieverdiene som faktisk leveres av Open-Meteo Marine.
- Tidevannsgrafen viser de tre kurvene uten svarte «Flo»/«Fjære»-tekster eller svarte punktmarkører. Neste flo og fjære vises fortsatt i sammendragskortene.
- På PC kan du holde musepekeren over grafen. På iPhone kan du trykke for å se dato, klokkeslett, verdi og retning.
- Detaljvinduet bruker samme GPS-posisjon, dato og klokkeslett som Dykk-siden.
- Lukk med krysset, Escape-tasten eller ved å trykke utenfor vinduet.

## Last opp til GitHub

1. Pakk ut ZIP-filen.
2. Last opp innholdet til roten av Kystblikk-prosjektet og behold mappestrukturen.
3. Erstatt eksisterende filer når GitHub spør.
4. Gjør én commit og vent til GitHub Pages er ferdig.
5. Oppdater siden én gang med `Ctrl + F5` på PC. På iPhone kan siden lukkes og åpnes på nytt.

Det er **ikke nødvendig å endre Supabase** for denne oppdateringen.

## Kontrollert

- Hele den automatiske testsamlingen er kjørt.
- JavaScript-syntaks og HTML-struktur er kontrollert.
- 124 automatiske tester er bestått.
- PIN-koden ligger fortsatt bare i Supabase og er ikke lagt inn i nettsidekoden.
