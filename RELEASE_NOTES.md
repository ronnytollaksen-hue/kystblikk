# Ryddige vind-, bølge- og havstrømkort og ren tidevannsgraf – 2. desember 2026

- De synlige «Se graf»/«Se detaljer»-etikettene er fjernet fra forholdsflisene for å gi bedre plass på telefon. Hele flisen er fortsatt trykkbar og kan åpnes med tastaturet.
- Tidskortene i detaljert vindvisning har fått større minimumsbredde og et responsivt rutenett som bryter om på smalere PC-skjermer.
- Middelvind og vindkast står på hver sin tydelige rad. Enheten `m/s` er bundet til tallet og kan ikke havne på egen linje.
- Mobilkortene er litt bredere og kan fortsatt rulles vannrett uten at pil, himmelretning eller verdier overlapper.
- Utvidet bølgeprognose har fått samme type tidsbokser som vind og havstrøm, med tidspunkt, retningspil, himmelretning, bølgehøyde og bølgeperiode når data finnes.
- Havstrømkortene holder hastighet og `kn` samlet på én linje og har tydelig avstand mellom etikett, verdi, pil og himmelretning.
- Vind, bølger og havstrøm bruker nå samme kortbredde, typografi, klokkeslettplassering, pilområde, himmelretning og justering av etikett, verdi og enhet.
- Værflisen åpner en detaljvisning med værsymbol og tekst, lufttemperatur, nedbør i millimeter med tydelig én-timesperiode og temperaturutvikling for 48 timer eller 7 døgn.
- Sjøtemperaturflisen åpner en detaljvisning med temperatur i °C, valgt tidspunkt, kilde og utvikling over perioden når Open-Meteo Marine leverer en tidsserie. Manglende timer fylles ikke inn.
- De svarte «Flo»/«Fjære»-etikettene og punktmarkørene er fjernet fra selve tidevannsgrafen.
- Kurvene, vannstand i centimeter, sammendragskortene for neste flo og fjære og valget mellom sjøkartnull og NN2000 er beholdt.
- Ingen endring er nødvendig i Supabase.

# Mobil vindkort, vindkast og detaljert tidevann – 2. desember 2026

- Hvert tidskort under «Vindretning de neste 7 døgnene» viser nå klokkeslett, retningspil, himmelretning, middelvind og vindkast.
- Middelvind og vindkast har egne etiketter og vises alltid i m/s.
- Kortene har fått reservert plass mellom pil, himmelretning og verdier. På iPhone vises de som store, horisontalt rullbare kort uten overlapping.
- Vannstand vises i centimeter på både hovedkortet og i detaljvisningen.
- Detaljert tidevann viser vannstand nå, neste fjære og neste flo med klokkeslett og høyde i centimeter.
- Tidevannsgrafen skiller mellom målt vannstand, vannstandsvarsel og beregnet tidevann.
- Brukeren kan velge sjøkartnull eller NN2000. Kystblikk henter egne stedstilpassede datasett fra Kartverket for hvert referansenivå og kontrollerer svarets referansekode.
- NN2000-valget deaktiveres med en tydelig forklaring dersom Kartverket ikke leverer NN2000 for valgt GPS-punkt.
- Ingen endring er nødvendig i Supabase.

# Kystblikk – vind- og havstrømretning i detaljvisningen

- Vind viser tydelige retningspiler gjennom de neste 48 timene eller 7 døgnene, i tillegg til middelvind og vindkast.
- **Havstrøm** er nå klikkbar og viser strømstyrke i **knop** med retningspiler langs tidsaksen.
- En diskret markering og informasjonsboks viser dato, klokkeslett, verdi og retning ved peker på PC eller trykk på iPhone.
- Egen retningstidslinje under grafen gjør større retningsendringer lette å skanne uten å gjøre selve grafen rotete.
- Løsningen følger valgt GPS-posisjon, dato og klokkeslett og bruker Kystblikks eksisterende design.

# Tidligere: detaljvisning for Vind, Bølger og Tidevann

- Flisene **Vind**, **Bølger** og **Tidevann** på Dykk-siden er klikkbare og kan også åpnes med tastaturet.
- Et eget, lukkbart detaljvindu viser graf for **neste 48 timer** eller **neste 7 døgn**.
- Vindgrafen viser middelvind og vindkast. Bølgegrafen viser samlet bølgehøyde, dønning og vindbølger. Tidevannsgrafen viser beregnet astronomisk tide.
- Detaljene følger samme valgte GPS-posisjon, dato og klokkeslett som den kompakte hovedoversikten.
- Løsningen bruker innebygde SVG-grafer uten et nytt eksternt JavaScript-bibliotek og er tilpasset PC og iPhone.
- Eksisterende menyer, kart, Mine steder, ryddeaksjoner, Supabase-registrering og KSDK-data er beholdt.

# Kystblikk – aktiv Supabase-registrering

- Ryddeaksjoner er koblet til det aktive Kystblikk-prosjektet i Supabase.
- Skjemaet sender PIN, dato, sted, GPS-posisjon og tonn til `registrer-ryddeaksjon`.
- Edge Function støtter nå både offentlig lesing av kartdata/summer og PIN-beskyttet registrering.
- Den lagrede aksjonen lastes inn i kartet straks, og årets og samlet antall tonn beregnes på nytt automatisk.
- Den bekreftede aksjonen ved Vedavågen 6. juni 2026 på 22,5 tonn hentes fra databasen; den er ikke hardkodet i nettsiden.
- Eksisterende menyer, kart, værfunksjoner og alle 330 KSDK-funn er beholdt.

# Kystblikk – menyrekkefølge og klargjort sikker registrering

- Hovedmenyen er endret til **Dykk – Sjøkart – Redskapsfunn – Ryddeaksjoner – Skjellsanking – Mine steder** på alle sider.
- Database, SQL, Row Level Security, offentlig lesing, Edge Function, serverside PIN-kontroll og forsøkssperre er ferdig implementert i pakken.
- Denne eldre pakken manglet fortsatt kobling til det faktiske Supabase-prosjektet. Det er rettet i avsnittet **aktiv Supabase-registrering** øverst.

# Kystblikk – Ryddeaksjoner med kartvalg og lagrede kartpunkt

- Ryddeaksjoner har fått samme grunnkart, flyfoto, dybdekoter, sjømerker, lagkontroller, musezoom og berøringszoom som Redskapsfunn.
- Trykk eller klikk i kartet for å plassere og flytte markøren. Markøren kan også dras, og **Bruk min posisjon** fungerer på støttede enheter.
- Breddegrad og lengdegrad valideres i både nettleseren og serverfunksjonen og lagres sammen med dato, sted og tonn.
- Lagrede ryddeaksjoner vises offentlig som kartpunkt med dato, sted og tonn. Direkte tilgang til databasetabellen og interne metadata er fortsatt sperret.
- Den nye aksjonen lastes inn i kartet straks etter vellykket lagring.
- Kart og skjema er tilpasset både iPhone og PC.

# Kystblikk – Ryddeaksjoner med sikker PIN

- Ny mobilvennlig side **Ryddeaksjoner** med offentlig sum av innsamlede tonn for inneværende år og alle år.
- Registreringsskjemaet bruker firesifret klubb-PIN, dato, sted, tonn og GPS-punkt per aksjon.
- PIN kontrolleres bare i en Supabase Edge Function og lagres ikke i JavaScript, GitHub eller nettleserlagring.
- Fem feil forsøk gir 15 minutters serverside-sperre. Kartfeltene er offentlig tilgjengelige gjennom en avgrenset databasefunksjon; direkte tabelltilgang er sperret.
- Nytt mørkt marineblått og turkist banner med grønn container og sjødekk, med tekstplass til venstre.
- Integrasjonen leveres avslått til prosjektadresse, serverhemmeligheter, RLS, Origin-kontroll og forsøkssperre er testet i det faktiske Supabase-prosjektet.
- Alle eksisterende Kystblikk-funksjoner og KSDK-data er beholdt.


# Kystblikk – siktside og siktflis fjernet

- Menypunktet og siden **Sikt i sjøen** er fjernet.
- Siktflisen og registrering av lokal sikt er fjernet fra dykkeoversikten.
- Tilhørende JavaScript, stiler, datakildefil og tester er ryddet bort.
- Vær, vind, bølger, havstrøm, sjøtemperatur, tidevann, kart og KSDK-data er beholdt.


# Kystblikk – like store kart og høyoppløselig flyfoto

- Redskapsfunn har nå samme store kartstørrelse og samme lagvalg som Sjøkart på PC og telefon.
- Grunnkart, **Flyfoto HD**, dybdekoter, sjømerker og KSDK-funn styres med tydelige knapper utenfor kartflaten.
- Dybdekotene er et gjennomsiktig overlegg og kan justeres fra 20 til 100 prosent, slik at flyfotoet ikke skjules.
- Årfilteret er beholdt og ligger utenfor kartflaten.
- Alle 330 KSDK-funn, årtelling, startutsnitt i Kopervik, vanlig kartzoom og zoom til valgt funn er beholdt.
- Flyfotoet bruker Esri World Imagery og tillater høyere detaljzoom enn forrige versjon.
- Vurderingen av Gule Sider, Norge i bilder, Esri og bruksrettigheter ligger i `KARTTJENESTE-OG-BRUKSRETTIGHETER.md`.

# Kystblikk – større sjøkart, tydelige kartlag og satellittfoto

- Tekstkolonnen ved siden av sjøkartet er fjernet, slik at kartet bruker hele innholdsbredden på PC og telefon.
- Lagvalgene ligger i et tydelig panel over kartet og dekker ikke kartflaten.
- Nytt grunnkart med satellittfoto kan velges ved siden av vanlig sjøkart.
- Satellittfoto bruker et eget transparent overlegg med dybdekoter og dybdetall, uten det heldekkende `Dybdelag`-laget.
- Dybdekoter, sjømerker og lagrede steder kan slås av og på hver for seg.
- Gjennomsiktigheten på dybdekotene kan justeres fra 20 til 100 prosent.
- En kort merknad forklarer at satellittfoto bare kan gi en pekepinn på bunnforhold i klart og grunt vann.
- Kartet er gjort høyere på både PC og telefon.

# Kystblikk – velg lokasjon for planlagt dykk

- «Se forholdene» er erstattet med **Velg lokasjon**.
- Et detaljert sjøkart åpnes i et eget vindu med Kopervik som standard.
- Trykk i kartet for å velge GPS-punkt for dykket.
- Valgt punkt brukes av alle vær- og sjøprognoser sammen med valgt dato og klokkeslett.
- Dykkestedet kan navngis og lagres direkte i **Mine steder**.
- Eksisterende GPS-knapp, dato- og tidsvalg, kart, data og øvrige funksjoner er beholdt.

# Kystblikk – lokal bølgeprognose og retningspil

- Bølgekortet har fått en tydelig retningspil. Teksten viser hvor bølgene kommer fra, mens pilen peker i bevegelsesretningen.
- Bølgeprognosen viser høyde, retning, vanlig periode og topp-periode når data finnes.
- Dønning og vindbølger vises separat med høyde, periode og retning.
- «Bruk min posisjon» sender GPS-koordinatene til nærmeste sjømodellrute for vær, bølger, havstrøm og tidevann.
- Sjøprognosen foretrekker en havrute, slik at kystnære GPS-posisjoner ikke blir tolket som en landrute.
- Valgt dato og klokkeslett for planlagt dykk beholdes når posisjonen oppdateres.
- Open-Meteo Marine er beholdt som bølgekilde fordi den eksisterende appen allerede har fungerende tilgang til kilden, og samme dokumenterte timeprognose inneholder høyde, retning, periode, dønning og vindbølger. Kilden har om lag 5 km bølgeoppløsning.
- MET Norway Oceanforecast ble vurdert som en mer detaljert norsk kystkilde (ned til 800 m i dekningsområdene), men den enkle punktresponsen dokumenterer høyde og retning uten den nødvendige bølgeperioden. BarentsWatch har åpne punktendepunkter, men er ikke gjort til en avhengighet.
- Direkte kall fra byggemiljøet til både Open-Meteo og MET Norway ble blokkert med HTTP 403 av miljøets nettverksfilter. Integrasjonen er derfor begrenset til den allerede fungerende Open-Meteo-kilden, dokumenterte felt og automatiske strukturtester; appen viser tydelig «utilgjengelig» hvis nettleseren ikke får et gyldig svar.

# Kystblikk – planlagt dykk med felles prognosetidspunkt

- Ny knapp for valg av dato og klokkeslett ligger sammen med «Velg lokasjon» og «Bruk min posisjon».
- Vær, vind, vindkast, bølger, havstrøm, tidevann og sjøtemperatur bruker samme valgte tidspunkt og sted.
- Valgt prognosetidspunkt vises tydelig over kortene og i kildestatusen.
- Kystblikk bruker timeprognoser for valgt tidspunkt og faller ikke tilbake til nåverdier når prognosen mangler.
- Manglende data merkes som utilgjengelig for valgt tidspunkt.
- Valg av GPS-posisjon beholder planlagt tidspunkt, mens Kopervik fortsatt er standardsted.
- Datovelgeren støtter de neste 14 dagene; hver datakilde kan ha en kortere prognoseperiode.

# Kystblikk – tidehøyde og retning i det kompakte kortet

- Tidevannskortet viser igjen vannstand.
- Kortet viser om sjøen er på vei mot flo eller fjære.
- «Høyere enn normalt», «Lavere enn normalt» eller «Som normalt» er beholdt som en liten tekst nederst i kortet.
- Den kompakte kortstørrelsen beholdes uten graf eller omfattende detaljdata.
- Kartverkets data, valgt GPS-posisjon og øvrige vær- og sjøfunksjoner er uendret.

# Kystblikk – kompakt tidevann og nedbørsmengde

- Tidevann og sjø vises nå i et vanlig kompakt kort på samme størrelse som værkortet.
- Kortet viser bare om vannstanden er høyere, lavere eller omtrent som normalt, sammenlignet med astronomisk tide.
- Den store tidevannsgrafen, flo/fjære-feltene og de detaljerte vannstandstallene er fjernet fra oversikten.
- Værkortet viser forventet nedbørsmengde i millimeter for de neste seks timene når gjeldende prognose viser regn eller yr.
- Vind- og havstrømpilene har fått et eget reservert område på PC, mindre størrelse og trygg avstand til alle tekstverdier.
- Mobilplassering, tydelig retning og de fire styrkenivåene er beholdt.
- Værsymboler, vind- og strømpiler, GPS-oppdatering og øvrige avtalte funksjoner er beholdt.

# Kystblikk – vær-, strøm- og vannstandssymboler

- Egne værsymboler for sol, skyer, regn, snø, tåke og torden.
- Vind- og strømpiler viser retning og fire styrkenivåer; tallverdier i m/s og knop er beholdt.
- Tidevannskortet henter Kartverkets vannstandsdata for valgt GPS-posisjon.
- Vannstand vises i cm over middelvann (MSL), mens avvik vises separat mot astronomisk tide ved samme tidspunkt.
- Neste flo/fjære, værbidrag og graf vises når data finnes. Manglende observasjoner merkes tydelig.
- Layouten er tilpasset både iPhone og PC.

# Kystblikk – versjonsnotater

## Kopervik som pålitelig standardposisjon – 1. desember 2026

- Rettet en feil der manglende `lat`- og `lon`-verdier ble tolket som koordinatene `0,0`.
- Sjøkart åpner nå i Kopervik når adressen ikke inneholder en gyldig valgt posisjon.
- Redskapsfunn beholder Kopervik som første kartutsnitt og tilpasses ikke automatisk til alle funn.
- Kartfilene har fått ny versjonsmerking, slik at nettleseren laster rettelsen i stedet for en gammel mellomlagret fil.
- Toppseksjonene på PC bruker igjen samme sentrerte maks-bredde som hovedinnholdet, med luft på sidene.
- Den kompakte mobilhøyden og like hero-høyder på tvers av sidene er beholdt.

## Like toppseksjoner og nye sidebilder – 1. desember 2026

- Alle hovedsidene bruker nå samme topphøyde og samme responsive oppførsel på telefon og datamaskin.
- **Dykk** beholder det eksisterende undervannsbildet.
- **Sjøkart** har fått en ny kartillustrasjon i Kystblikk-fargene.
- **Redskapsfunn** viser en slitt teine som løftes fra bunnen med en rød løfteballong.
- **Mine steder** har fått en egen illustrasjon med dykkesteder og posisjonsmarkører.
- **Skjellsanking** har fått et eget undervannsbilde med blåskjell.
- Bildeplassering, tekstkontrast og knapper er tilpasset både smale og brede skjermer.
- Kart, værdata, skjellsanking, redskapsdata og oppdateringsflyt er ikke endret.

## Kopervik som standard kartutsnitt – 1. desember 2026

- Sjøkart og Redskapsfunn starter nå på Kopervik med samme lokale zoomnivå.
- GPS-posisjon, lagrede steder, vanlig zoom og panorering er beholdt.
- Årsfilter og navigasjon fra **Siste funn** kan fortsatt flytte og zoome Redskapsfunn-kartet.
- Kartdata, funndata, telling og øvrige funksjoner er uendret.

- Toppseksjonen på startsiden er omtrent halvert i høyde på iPhone, med mindre overskrift, tettere luft og knapper ved siden av hverandre.
- Appikonet bruker igjen en dykker i sideprofil over en turkis bølge.
- Nye ikonfilnavn reduserer risikoen for at iPhone viser det gamle fyrtårnikonet fra mellomlageret.
- Sjøkart, værdata, skjellsanking, redskapsfunn, datafiler og oppdateringsflyt er ikke endret.

## Skjellsanking, klorofyllkilde og nytt appikon – 1. desember 2026

- Nytt menypunkt **Skjellsanking** med 27 målesteder fra Mattilsynets sist kontrollerte oversikt.
- Hvert målested viser varselstatus, prøvedato og lenke til originalkilden. Manglende gyldig prøve vises som **Ikke målt**; eldre prøver blir **Utløpt**.
- Direkte datatilgang er testet før integrasjon. Test fra byggemiljøet fikk HTTP 403, og ingen stabil, dokumentert nettlesertilgang ble bekreftet. Automatisk henting er derfor ikke aktivert.
- Havforskningsinstituttets satellittklorofyll er holdt tydelig adskilt fra lokal dykkerrapportert sikt. Ingen sikt i meter beregnes fra klorofyll.
- Et automatisk klorofyllkart er ikke aktivert fordi et stabilt og testbart kartlag eller API ikke ble bekreftet.
- Nytt appikon med fyrtårn, lysstråle og bølger erstatter motivet som kunne se ut som en ugle. Nye filnavn brukes for å unngå gammelt iPhone-mellomlager.
- Eksisterende sjøkart, dybdedata, værpaneler, 330 KSDK-funn og semiautomatisk oppdatering er beholdt.

## Chrome, musehjul og felles dybdekart – 1. desember 2026

- Sjøkart og Redskapsfunn bruker nå én felles kartkonfigurasjon for grunnkart, Kartverkets dybdelag og sjømerker.
- Kartverkets WMS-forespørsler sendes konsekvent med WMS 1.1.1, EPSG:3857 og store parameternavn for bedre kompatibilitet i Chrome.
- Versjonsnummer på lokale kartfiler tvinger Chrome til å hente den nye konfigurasjonen i stedet for en eldre mellomlagret fil.
- Musehjulet zoomer inn og ut rundt musepekeren i begge kartene. Berøringszoom på iPhone er beholdt.
- Redskapsfunn har fått dybdelag, dybdekoter, dybdepunkter og sjømerker uten å endre KSDK-markører, årsfarger, årfilter eller zoom fra Siste funn.
- Kartfliser bruker fortsatt ikke tvungen CORS-modus, slik at den fungerende iPhone-visningen bevares.

## Bilder, iPhone-ikon og dybdekart – 1. desember 2026

- Gjenopprettet den godkjente Kystblikk-logoen som lokal bildefil.
- Lagt inn egne 180 × 180, 192 × 192 og 512 × 512 ikonfiler med nye referanser, slik at nettleser- og iPhone-ikon ikke bruker den tidligere manglende filen.
- Erstattet den enkle strektegningen i starten med et lokalt, fotorealistisk undervannsbilde.
- Fjernet tvungen CORS-modus fra OpenStreetMap- og OpenSeaMap-bildene. Den innstillingen kunne få iPhone/Safari til å avvise ellers gyldige kartfliser.
- Lagt til Kartverkets «Sjøkart – Dybdedata WMS» med `Dybdelag`, `Dybdekontur` og `Dybdepunkt` i EPSG:3857 via WMS 1.1.1.
- Kartstatus blir først grønn etter at både grunnkart og dybdedata faktisk har levert minst én kartflis.
- Feil på grunnkart, dybdedata og sjømerker vises hver for seg. Appen sier ikke lenger at kartet er lastet bare fordi Leaflet startet.
- Erstattet standard Leaflet-bildemarkør for valgt sted med en lokal vektormarkør, slik at det ikke vises et ødelagt markørikon.
- KSDK-kart, værpaneler, redskapsdata og øvrige funksjoner er beholdt.

## Rettelse 1. desember 2026

- Nettleseren tvinges til å laste den nye JavaScript-filen i stedet for en eldre mellomlagret versjon.
- Dette gjenoppretter totalen under **Redskapsfunn**, årvalgene og klikk/zoom fra **Siste funn**.
- Kart, årsfarger, alle 330 eksisterende funn og årskortet med 213 funn i 2026 er beholdt.

# Kystblikk - release notes

## Funnår og klikkbar liste

- Kartet viser 330 unike KSDK-funn fra 2021–2026.
- Kartpunktene fargekodes etter funnår, ikke redskapstype.
- Årsknappene fungerer både som tegnforklaring og filter.
- **Redskapsfunn** teller unike redskaps-ID-er for ett eller flere valgte funnår og oppdateres umiddelbart.
- Kortene under **Siste funn** er klikkbare. Et trykk åpner kartdelen, velger riktig år, zoomer til redskapets GPS-posisjon og åpner detaljvinduet.
- Hovedsiden viser fortsatt bare antallet for inneværende år.
- Den semiautomatiske importen beholder alle år og beskytter hvert publisert år mot utilsiktet datatap.

## Kartfiks

- Leaflets kritiske kartstiler ligger nå lokalt i `leaflet-fallback.css`, slik at kartfliser og kartlag plasseres riktig selv om den eksterne stilfilen ikke lastes.
- OpenStreetMap-fliser hentes fra det kanoniske endepunktet uten deldomener.
- Kartet måler størrelsen på nytt etter innlasting og ved responsive størrelsesendringer.
- Alle 213 gyldige KSDK-posisjoner tegnes i et eget kartlag, med validering av koordinater.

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


## Ny navigasjon og dykkeoversikt – 1. desember 2026

- **Dykk** er ny startside med kompakt topp og samlet oversikt for vær, vind, bølger, tidevann, havstrøm, sjøtemperatur og lokalt registrert sikt.
- Liveverdier aktiveres bare når vær- og havkilden svarer med forventede verdier. Feil vises tydelig uten å fylle inn gjetninger.
- **Sjøkart** har eget menypunkt med grunnkart, sjømerker, egen posisjon og lokalt lagrede steder.
- **Mine steder** lagrer dykkesteder og notater bare på brukerens egen enhet.
- **Redskapsfunn** har fått egen side. Alle 330 funn, 213 funn i 2026, årsfarger, årvalg, telling, kart og klikk/zoom fra Siste funn er beholdt.
- Den kompakte toppen brukes videre, også på iPhone.
- Eksisterende godkjent logo beholdes som `kystblikk-logo.png` og er koblet til Apple-hjemskjermikon og nettappmanifest. Det er ikke laget en ny logovariant.


## Vind og havstrøm – 1. desember 2026

- Vind vises alltid i **meter per sekund (m/s)**.
- **Middelvind** og **vindkast** vises som to egne verdier, med vindretning separat.
- Havstrøm vises i **knop (kn)** med egen strømstyrke og strømretning.
- Strømverdier konverteres bare når datakilden oppgir en kjent måleenhet. Manglende eller ukjent enhet/retning vises som utilgjengelig, ikke som et anslag.
- Havstrøm er tydelig merket som en **modellert strømprognose** med cirka 8 km oppløsning og begrenset kystnær nøyaktighet.
- Øvrige Kystblikk-funksjoner og KSDK-data er uendret.


# Kystblikk – Sikt i sjøen, værtekst og neste tidevann

- Ny side **Sikt i sjøen** med Copernicus Marine-lag for Secchi-dybde, klorofyll-a og partikler der faktisk datatilgang og pikseldekning består en nettlesertest.
- Karmøy ligger innenfor den dokumenterte Nord-Atlanteren-dekningen. Lag med manglende tilgang, sky-/landmaskering eller tomme piksler aktiveres ikke.
- Satellittindikatorer beskrives som overflateinformasjon og vises ikke som nøyaktig horisontal sikt i meter.
- Lokale dykkerrapporter lagres separat med sted og tidspunkt. Eksisterende lokale siktdata beholdes.
- Havforskningsinstituttets Algestatus er lagt inn som separat originalkilde uten automatisk lokal konklusjon.
- Værkortet har fått en egen tekstlig værbeskrivelse basert på faktisk værkode.
- Tidevannskortet viser klokkeslett for neste høyvann eller lavvann, samtidig som vannstand, retning og høyere/lavere enn normalt er beholdt.
- Alle eksisterende KSDK-data, kart, lag, prognoser, Mine steder og oppdateringsflyt er beholdt.

## 02.12.2026 – Redskapsfunn leser Supabase automatisk

- Redskapsfunn henter kartpunkter fra `fiskeridir_gear_finds`.
- Årstellinger hentes fra `fiskeridir_club_gear_counts`.
- Den manuelle knappen «Oppdater data» er fjernet.
- Årfilter, årsfarger, kartzoom, siste funn og eksisterende kartlag er beholdt.
- En egen offentlig lesefunksjon holder Supabase-service-nøkkelen på serveren.
- Ryddeaksjoner er ikke endret.
