# Valideringsrapport – 02.12.2026

## Bestått lokalt

- Fem automatiske tester for parser og sikkerhet.
- Komplett testfil med 333 rader ble lest.
- 330 unike KSDK-ID-er ble beholdt.
- Én identisk duplikat ble fjernet.
- To rader fra andre klubber ble filtrert bort.
- Historisk kontroll ble nøyaktig 330: 110 liten teine, 153 stor teine, 0 line, 26 garn, 38 ruse og 3 anna.
- Testfilen har 12 funn i 2026 for å kontrollere at årstellingen holdes separat. **12 er testdata, ikke et bekreftet virkelig tall.**
- Manglende påkrevde felt, motstridende duplikat-ID og bortfall av tidligere importert ID stopper importen.
- Tørrkjøring lager kontrollert JSON uten databasekall.

## Ekte nedlasting

En faktisk nettleseråpning av Fiskeridirektoratets side ble forsøkt. Kjøremiljøets nettverkspolicy svarte HTTP 403 før Tableau kunne lastes. Derfor kunne ikke faktisk Full Data-fil eller de virkelige feltnavnene verifiseres her.

## Aktiveringsstatus

**Ikke aktivert.** Daglig tidsplan er kommentert ut. Før aktivering må den manuelle GitHub Actions-jobben med `commit=false` lykkes mot den ekte Tableau-visningen. Deretter må resultatfilen kontrolleres før én manuell `commit=true`-kjøring.
