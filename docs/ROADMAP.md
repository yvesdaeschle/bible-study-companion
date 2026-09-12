# Roadmap

Offene Arbeiten am bestehenden Plugin. Alles hier betrifft Code, den es schon
gibt — Leser, Studienbereich, Markierungen, Medien.

Die frühere Fassung dieser Datei war eine Sammlung von Ideen, in der Fertiges,
Verworfenes und Ungeprüftes nebeneinanderstanden. Sie ist ersetzt. Was hier
steht, ist nachgeprüft; jeder Punkt nennt die Stelle im Code.

---

## Erledigt

| Was | Wo |
| --- | --- |
| Vault-Durchlauf für Pipe-Aliase verlor fremde Änderungen | `src/obsidian/pipeMigrationRunner.ts` |
| `app.workspace.openLinkText` wurde ausgetauscht statt zugehört | `src/main.ts` — jetzt nur noch über Klickereignisse, auch in ausgeklappten Fenstern |
| Umschalt+Klick auf eine Bibelstelle wurde abgefangen | `src/main.ts` — Zusatztasten gehören Obsidian |
| Versnummer und Farbpunkte waren auf dem Telefon 23 bzw. 19 Pixel gross | `styles.css` — jetzt 34 Pixel, das Menü bricht in zwei Reihen um |
| Drei Stellen griffen positionsweise in `BIBLE_BOOKS` | `bookByNumber()` in `src/data/bibleBooks.ts` |
| Dieselben sechs Tastenkürzel standen viermal im Code | `src/views/noteEditorKeymap.ts` — eine Liste, vier Anmeldestellen |
| Auf dem Telefon gab es kein Blättern durch Wischen | `src/core/swipe.ts` + `BibleReaderView` |
| Über Links in Studienkarten erschien keine Vorschau | `src/views/hoverPreview.ts` — Obsidians eigene Seitenvorschau |
| Drei Prompt-Dokumente und eine veraltete Ideensammlung in `docs/` | entfernt; diese Datei ersetzt sie |
| `resetMentionPatterns` und `resetBookLookup` waren „nur für Tests" und wurden von keinem Test benutzt | entfernt |
| `StudyPane.ts` trug 964 Zeilen und fünf Aufgaben | aufgeteilt: `noteEditor.ts`, `studyMentions.ts`, `studySection.ts` — `StudyPane.ts` jetzt 447 Zeilen |
| Zwei Vault-Tests setzten voraus, dass der Bibelordner unmarkiert ist | `tests/__tests__/support/highlights.ts` — sie rechnen jetzt die richtige Markierungsnummer aus |
| Kein Testvault | `scripts/setup-test-vault.mjs` + `npm run test:vault` |

---

## Offen

### 1. Tastenkürzel — eine Schicht statt vier

`Mod+Enter`, `Esc`, `Mod+B/I/K` und `Tab` werden weiterhin an vier Stellen
abgefangen: der Scope der Ansicht, ein eigener Scope im Studienbereich, ein
Zuhörer am Fenster und einer am Textfeld. *Was* jede Taste tut, steht seit
`noteEditorKeymap.ts` nur noch an einer Stelle — *dass* sie viermal abgefangen
wird, bleibt.

Die Schichten stammen aus `20cc144`, wo Obsidian die Kürzel vorher global
abgefangen hat. Welche davon das verhindert, lässt sich nur in Obsidian selbst
feststellen.

**Nächster Schritt:** im Vault prüfen, ob `app.keymap.pushScope` allein
reicht. Wenn ja, fallen die Aufnahme am Fenster und der Scope der Ansicht weg.

### 2. Psalmen-Überschriften werden nicht angezeigt

124 Kapitel tragen vor Vers 1 eine Zeile `###### -` mit der Überschrift des
Psalms (*„Ein Musikstück von David."*). `chapterParser` erkennt als Vers nur
`###### <Zahl>`; die Überschrift fällt damit weg und ist im Leser unsichtbar.
In der JW Library steht sie kursiv über Vers 1.

Nachgeprüft an Psalm 23: das Ansichtsmodell liefert die Verse 1–6, die
Überschrift kommt in keinem davon vor.

**Zu entscheiden:** eigenes Feld im Ansichtsmodell (`superscription`), damit
sie gezeichnet werden kann, ohne ein Vers zu sein — markieren und Notizen
sollen daran ausdrücklich *nicht* hängen.

### 3. Bibel-Ansicht in zwei Blätter trennen

Der Leser ist *eine* `ItemView` mit einer Teilung darin. Obsidian verschiebt
nur ganze Blätter; der Studienbereich lässt sich deshalb nicht auf einen
zweiten Bildschirm ziehen. Unterhalb von 650 Pixeln wird aus der Teilung ein
Reiterpaar, was den Fall auf dem Telefon abdeckt — auf dem Rechner bleibt es
eine Einschränkung.

**Möglicher Weg:** ein zweiter Ansichtstyp plus ein Befehl
„Studienbereich lösen".

### 4. Wächter erweitern

`tests/__tests__/architecture.test.ts` prüft bisher nur, dass `src/core/` und
`src/data/` Obsidian nicht importieren. Ergänzen:
`src/views/` und `src/indexers/` dürfen `node:fs` nicht importieren, und
`src/core/` darf nicht aus `src/views/` oder `src/obsidian/` lesen.

---

## Bewusst nicht gebaut

- **Begleit-Panel „Bibelstellen im Dokument"** — modular nachrüstbar.
- **Lokaler Vers-Graph** — konzeptionell erfasst, nicht gebaut.
- **Weitere Sprachen** — die Matrix in `src/core/languageService.ts` hält sie
  offen; aktiv ist Deutsch.
- **Eigene Vorschau-Fenster, eigener Markdown-Renderer, eigene Galerie** —
  dafür gibt es Obsidians Seitenvorschau, `MarkdownRenderer` und Einbettungen.

---

## Später, getrennt

Der Import einer Studienbibel aus einer `.jwpub` wird als eigener
Machbarkeitsnachweis begonnen und ist nicht Teil dieser Liste.

---

## Testvault

`/Users/yves/Documents/dev/testVault` — eingerichtet mit
`npm run setup:testvault`. Kopiert den Bibelordner aus dem echten Vault (nur
lesend), verknüpft `dist/` symbolisch und legt Beispielnotizen an. Das Skript
bricht ab, wenn Ziel und Quelle sich überschneiden.

`npm run test:vault` lässt die drei Vault-Tests dort laufen: alle 1189 Kapitel,
93 177 Markieroperationen an 31 078 Versen, Schreiben und Zurücklesen über die
Platte.

`mentionScanner.vault.test.ts` bleibt aussen vor — sie prüft benannte Notizen
des echten Vaults und läuft weiterhin in `npm test`, dort nur lesend.
