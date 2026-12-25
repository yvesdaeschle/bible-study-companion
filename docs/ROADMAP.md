# Offen

Nur, was noch nicht erledigt ist. Was fertig ist, steht im Code.

## Gerätetest

Auf iPad und iPhone ist das Plugin bislang überwiegend mit Obsidians Mobil-Emulation
geprüft. Ein längerer Test auf echten Geräten (insbesondere Startzeit im Schlanken Modus
auf dem iPad) steht aus.

## Einbettung im Editor — zwei seltene Fälle

Mit Cursor in einer Einbettung zeigt die Live-Vorschau noch Obsidians eigene
„nicht gefunden“-Einbettung statt der Karte bei

- einer Einbettung am Ende der **allerletzten Zeile** (nichts dahinter zum Ersetzen),
- **zwei Einbettungen direkt hintereinander** (`![[…]]![[…]]`).

Die Entscheidung, wo die Karte sitzt, steht in `cardBehindSource()`
(`src/core/embedScanner.ts`).

## Eigenheiten von Kapiteldaten, die keine Fehler sind

Festgehalten in `tests/core/vaultIntegrity.test.ts`, damit sie nicht „behoben“ werden:

- **Verse laufen aufwärts ohne Wiederholung**, nicht zwingend von `1` bis `n` (manche
  Übersetzungen lassen z. B. einzelne Verse oder Abschnitte wie Johannes 7:53–8:11 aus).
- **Psalmen-Überschriften** stehen unter `###### -` als genau eine kursive Zeile (`*…*`).
