# Implementierungsplan — Bible Study Companion

Phase 1 (UX-Prototyp, `mockup.html`) ist abgenommen. Dieses Dokument plant die
Umsetzung als Obsidian-Plugin in neun Phasen. Jede Phase endet mit grünen Tests
und einem Commit.

---

## Leitprinzip: der Kern kennt Obsidian nicht

Obsidians API lässt sich in Vitest nicht importieren, ohne den halben Editor zu
mocken. Wer trotzdem alles direkt gegen `obsidian` schreibt, bekommt eine
Testsuite, die entweder nichts prüft oder ständig bricht.

Deshalb die Trennung:

```
src/core/**     reine Funktionen — String rein, String/Objekt raus.
                KEIN import from "obsidian". Hier liegen die echten Tests.
src/views/**    dünne Obsidian-Adapter: laden, rendern, Events.
src/indexers/** Vault-Zugriff, ruft core/ für alle Entscheidungen.
```

Faustregel: Sobald eine Funktion etwas *entscheidet* (parsen, benennen, umformen,
eine URL bauen), gehört sie nach `core/` und bekommt einen Test. Was nur
*bewegt* (Datei lesen, DOM anhängen), bleibt im Adapter und wird manuell geprüft.

Ein Test wacht darüber: `architecture.test.ts` schlägt fehl, sobald in `src/core/`
ein `from "obsidian"` auftaucht.

---

## Ablauf je Phase (Definition of Done)

1. Code schreiben
2. `npm test` — alle Tests grün
3. `npm run build` — ohne TypeScript-Fehler
4. `npm run deploy` + manuelle Prüfliste der Phase in Obsidian
5. Commit mit der unten angegebenen Nachricht

Bricht Schritt 2 oder 3, wird nicht committet. Schlägt Schritt 4 fehl, wird der
Fehler zur nächsten Aufgabe der laufenden Phase — nicht in die nächste geschoben.

---

## Phase 0 — Projektgerüst

**Ziel:** Ein leeres, aber lauffähiges Plugin, das sich bauen, testen und in den
Vault deployen lässt.

**Dateien**

```
package.json        Skripte: dev · build · test · test:watch · deploy
tsconfig.json       strict: true
esbuild.config.mjs  Bundle nach main.js, obsidian als external
vitest.config.ts
manifest.json       id: bible-study-companion
.gitignore          node_modules, main.js, *.js.map
src/main.ts         Plugin-Klasse, onload/onunload leer
```

`npm run deploy` baut und kopiert `manifest.json`, `main.js`, `styles.css` nach
`/Users/yves/Documents/Notes/.obsidian/plugins/bible-study-companion/`.

**Tests**

| Test | Prüft |
| --- | --- |
| `smoke.test.ts` | Vitest läuft überhaupt |
| `architecture.test.ts` | `src/core/` enthält kein `from "obsidian"` |

**Manuelle Prüfung:** Plugin erscheint in Obsidian, lässt sich aktivieren und
deaktivieren, Konsole bleibt sauber.

**Commit:** `chore: Projektgerüst mit esbuild, TypeScript und Vitest`

---

## Phase 1 — Kern: Daten, Parser, Pfade, Deep-Links, Codec

Die wichtigste Phase für die Testabdeckung. Alles hier ist reine Logik und damit
vollständig automatisiert prüfbar.

**Dateien**

```
src/data/bibleBooks.ts       66 Bücher, isoliert und vom Nutzer editierbar
src/core/types.ts            BibleBook, ScriptureRef, Highlight, VerseNote …
src/core/referenceParser.ts  parseReference · findBook · formatRef
src/core/pathResolver.ts     NFC-Normalisierung · Einkapitel-Sonderfall
src/core/chapterParser.ts    "###### N" + Absatz ⟶ Map<Vers, Text>
src/core/languageService.ts  LANGS-Matrix · jwLibraryUrl · wolUrl
src/core/highlightCodec.ts   parse · serialize · plain
```

**Tests** — die vier Fallen, die im Prototyp real aufgetreten sind, bekommen
jeweils einen eigenen Testfall:

| Datei | Fälle (Auswahl) |
| --- | --- |
| `referenceParser.test.ts` | Volle Namen `1. Mose 1:1`, `Matthäus 24:14` · Kürzel `1mo`, `1.mo`, `mt`, `apg` · Fremdsprachige Aliase `gen`, `genesis` · Umlaut-Varianten `1koenige`, `matthaeus`, `sprueche` · Bereiche `1Mo 49:14-15`, `Off 21:3-4` · Trennzeichen `:` `,` `.` `#` · Whitespace-Toleranz · Präfixsuche `offenb` · Kapitel über Maximum ⟶ `null` · Unbekanntes Buch ⟶ `null` · Leereingabe ⟶ `null` · Invertierter Bereich `49:15-14` |
| `pathResolver.test.ts` | Normalfall `01 1. Mose/1. Mose 49.md` · **Einkapitel-Bücher** ⟶ `31 Obadja/Obadja.md`, nicht `Obadja 1.md` (betrifft Obadja, Philemon, 2./3. Johannes, Judas) · **NFD-Ordnernamen** `Könige` werden gefunden · Umlaut-Bücher rundum |
| `chapterParser.test.ts` | `###### 14` + Folgeabsatz · Mehrzeilige Verse · Kopfzeile und Navigationszeile werden ignoriert · Lücken in der Nummerierung · Leere Datei ⟶ leere Map |
| `deepLinks.test.ts` | `jwlibrary:///finder?bible=01001010&wtlocale=X` · Bereich `01049014-01049015` · Nullpolsterung 2/3/3 Stellen · WOL-URL mit `#study=discover` · Sprachumschaltung de ⟶ en ändert Symbol und Basispfad |
| `highlightCodec.test.ts` | **Emoji überlebt Roundtrip** (Regex braucht `u`-Flag, sonst zerstören Surrogate-Paare das Zeichen) · `plain()` entfernt Markup restlos · Mehrere Markierungen pro Vers · Markierung ohne Emoji ⟶ Standardfarbe gelb · Verschachteltes `==` bricht nicht |
| `bibleBooks.test.ts` | Genau 66 Einträge · Nummern 1–66 lückenlos · Kein Alias doppelt vergeben · Jedes Buch über jeden seiner Aliase auffindbar |
| `vaultIntegrity.test.ts` | *Opt-in, überspringt sich ohne Vault:* Für alle 66 Bücher existiert der aufgelöste Pfad wirklich. Genau dieser Test hätte den Einkapitel-Sonderfall vor der Implementierung gefunden. |

**Commit:** `feat(core): Referenz-Parser, Pfadauflösung, Deep-Links und Highlight-Codec`

---

## Phase 2 — Bibel-Ansicht

**Ziel:** Lesen und Navigieren. Noch keine Markierungen, kein Studienbereich.

**Dateien**

```
src/views/BibleReaderView.ts   ItemView, UI-Name „Bibel"
src/views/BookPickerModal.ts   Hebr./Griech., adaptiv voll ⟷ kurz
src/core/chapterViewModel.ts   Markdown ⟶ Renderdaten (rein, testbar)
src/settings/settings.ts       Einstellungen + PluginSettingTab
styles.css
```

Die Umschaltung voll/kurz hängt an Obsidians `onResize()` der ItemView, nicht an
einem `ResizeObserver` — im Prototyp wurde der ohne festgehaltene Referenz
eingesammelt und feuerte nie.

**Tests:** `chapterViewModel.test.ts` — Vers mit und ohne Markierung, Reihenfolge
der Verse, Kopf- und Navigationszeilen der Kapiteldatei werden nicht als Vers
gerendert.

**Manuelle Prüfliste**

- [ ] Ribbon-Symbol öffnet „Bibel", Rechtsklick bietet die drei Öffnungsorte
- [ ] Vor/Zurück springt über Buchgrenzen (1Mo 50 ⟶ 2Mo 1)
- [ ] Omnibox: `1mo 49:14`, `gen 1:3`, `mt 24:14` scrollen und pulsieren
- [ ] Buch-Grid schaltet beim Verschmälern der Spalte auf Kurznamen
- [ ] Alle 66 Bücher öffnen sich — besonders Obadja, Philemon, Judas
- [ ] Verstext beginnt in allen Zeilen bündig (feste Nummernspalte)

**Commit:** `feat(reader): Bibel-Ansicht mit Kapitelnavigation und Buch-Grid`

---

## Phase 3 — Markierungen und die drei Kontextmenüs

**Ziel:** Sechs Farben, Menü 1/2/3, geschrieben als `==🔴 Text==` in die
Kapiteldatei.

**Dateien**

```
src/core/highlightOps.ts       apply · recolor · remove — rein auf Strings
src/ui/VersePopover.ts         Menü 1
src/ui/SelectionPopover.ts     Menü 2
src/ui/HighlightPopover.ts     Menü 3
src/editor/hideMarkerEmoji.ts  CM6-Decoration blendet 🔴 im Reader aus
src/commands/migrateHighlights.ts
```

`highlightOps` bekommt **niemals** ein DOM-Element, sondern den Verstext als
String plus Start/Ende. Damit ist die riskanteste Operation des ganzen Plugins —
Schreiben in deine Bibeldateien — vollständig testbar.

**Tests:** `highlightOps.test.ts`

- Teilmarkierung setzen, ganzen Vers markieren
- Farbe wechseln, ohne den Text zu verändern
- Markierung entfernen ⟶ exakt der Originalvers, zeichengenau
- Roundtrip apply ⟶ remove ist die Identität (über alle 33 Verse von 1Mo 49)
- Zwei Markierungen im selben Vers, unabhängig änderbar
- Auswahl über eine bestehende Markierung hinweg wird abgelehnt statt korrumpiert
- Verse mit Sonderzeichen (`Ịssachar`, `Sẹbulon`) bleiben unversehrt

**Manuelle Prüfliste**

- [ ] Alle drei Menüs öffnen an der richtigen Stelle und schließen sauber
- [ ] Menü 2 bleibt nach dem Loslassen der Maus stehen
- [ ] 🔴 ist im Reader unsichtbar, steht aber in der Datei
- [ ] Kopieren liefert Text ohne Emoji
- [ ] `Bible Study: Markierungen migrieren` läuft über `Resources/Bibel/`

**Commit:** `feat(highlights): 6-Farben-Markierungen mit drei Kontextmenüs`

---

## Phase 4 — Persönliches Studium: Notizen und Erwähnungen

**Dateien**

```
src/core/noteNaming.ts        Dateiname aus Bibelstelle + Selektion/Vers
src/core/mentionScanner.ts    findet Zitate in beliebigen Vault-Dateien
src/core/snippetExtractor.ts  Absatz um die Fundstelle herum
src/indexers/VaultVerseIndexer.ts   entprellt, im Hintergrund
src/views/StudyPane.ts        ein Stream, keine Tabs, Inline-Bearbeitung
```

**Tests**

| Datei | Fälle |
| --- | --- |
| `noteNaming.test.ts` | Präfix `1Mo 49-14 ` immer vollständig · Kürzung an der Wortgrenze bei `noteTitleMaxLength` · Ein überlanges Einzelwort wird hart geschnitten statt zu leerem Titel · Verbotene Zeichen `[ ] # ^ \| / \ : * ? " < >` entfernt · Kollision ⟶ ` (2)` |
| `mentionScanner.test.ts` | `[[1. Mose 49#14]]` (deine Hauptkonvention) · mit Alias `[[Richter 5#15\|15]]` · Bereich `[[1. Mose 49#14-15]]` · Fließtext `1Mo 49:14` · Kein Fehlalarm bei `1. Mose 49` ohne Vers, wenn nach Vers gesucht wird · Bibeldateien selbst werden ausgeschlossen |
| `snippetExtractor.test.ts` | Absatz um die Fundstelle · YAML-Frontmatter wird übersprungen · Fundstelle am Dateianfang und -ende · Sehr langer Absatz wird gekürzt |

**Manuelle Prüfliste**

- [ ] Notiz anlegen aus Menü 1, 2, 3 und aus dem Studienbereich
- [ ] Inline-Bearbeitung: ⌘↵ speichert, Esc verwirft, Verswechsel sichert
- [ ] Kartenfarbe folgt der Markierungsfarbe im Bibeltext
- [ ] Erwähnungen finden „Issachar war bereit…" und „Der Stamm Issachar…"
- [ ] „Zeile X anspringen" setzt den Cursor richtig
- [ ] Badge verschiebt die Textkante nicht

**Commit:** `feat(study): Versnotizen, Vault-Erwähnungen und Inline-Bearbeitung`

---

## Phase 5 — Medien

**Dateien**

```
src/core/mediaIndex.ts            YAML lesen/schreiben, Eintrag ergänzen
src/core/noteEmbedScanner.ts      ![[bild.png]] in Versnotizen finden
src/indexers/MediaIndexManager.ts
```

**Tests:** `mediaIndex.test.ts` — Leere Datei anlegen · Eintrag ergänzen, ohne
bestehende zu verlieren · Dieselbe Datei zweimal ⟶ kein Duplikat · Verse mit
Doppelpunkt als YAML-Schlüssel korrekt gequotet · Roundtrip lesen⟶schreiben
ändert nichts. `noteEmbedScanner.test.ts` — erkennt `![[…]]`, ignoriert `[[…]]`.

**Manuelle Prüfliste**

- [ ] Bilder erscheinen als Vorschau, Audio als Symbolzeile
- [ ] Fehlende Datei zeigt „nicht im Vault gefunden" statt leerem Kasten
- [ ] Bild in einer Notiz erscheint inline **und** unter Medien mit `AUS NOTIZ`
- [ ] Drag & Drop auf den Medienbereich legt keine leere Notiz an

**Commit:** `feat(media): Medien-Index, Bildvorschauen und Drag & Drop`

---

## Phase 6 — Transklusion und Scripture-Karten

**Dateien**

```
src/core/embedParser.ts             ![[Buch Kap#V-V]] in allen Schreibweisen
src/core/verseRangeExtractor.ts     Bereich aus Kapiteldatei holen
src/render/TransclusionProcessor.ts registerMarkdownPostProcessor
src/editor/livePreviewEmbeds.ts     CM6 ViewPlugin
```

**Tests:** `embedParser.test.ts` — `![[1. Mose 49#14-15]]` · `![[1Mo 49:14-15]]` ·
`![[Matthäus 24#14]]` · `![[Genesis 49#14-15]]` · normales `[[…]]` wird **nicht**
erfasst · Nicht-Bibel-Einbettungen bleiben unberührt.
`verseRangeExtractor.test.ts` — Einzelvers · Bereich · Bereich über das
Kapitelende hinaus wird gekappt · nicht existierender Vers.

**Manuelle Prüfliste**

- [ ] Karte rendert in Leseansicht **und** Live-Preview
- [ ] Titel springt in den Bibelleser, beide externen Links stimmen
- [ ] Obsidians eigene Einbettungs-Chrome ist verborgen
- [ ] Andere Einbettungen im Vault funktionieren unverändert

**Commit:** `feat(embeds): Scripture-Karten für Versbereiche`

---

## Phase 7 — Quick-Insert-Modal (Alt+B)

**Dateien**

```
src/core/insertBuilders.ts    baut Link-, Zitat- und Einbettungstext
src/modals/QuickInsertModal.ts
```

**Tests:** `insertBuilders.test.ts` — Link `[[1. Mose 49#14|1Mo 49:14, 15]]`
(Anker auf Startvers, Anzeige über den ganzen Bereich) · Zitat als
`> [!quote]`-Block mit Quellenangabe · Einbettung `![[1. Mose 49#14-15]]` ·
Einzelvers erzeugt keinen Bereich · JW-Kommastil bei Folgeversen.

**Manuelle Prüfliste**

- [ ] `Alt+B` öffnet überall im Vault
- [ ] ↵, ⇧↵, ⌘↵, ⌘G lösen die richtigen Aktionen aus
- [ ] Vorschau zeigt echten Verstext, ungültige Eingabe blockiert sauber

**Commit:** `feat(quick-insert): Modal mit vier Aktionen und Tastaturkürzeln`

---

## Phase 8 — Einstellungen, Dokumentation, Feinschliff

**Inhalt:** Einstellungs-Tab vollständig (Sprache, Öffnungsort, Ordnerpfade,
Medien-Index, `noteTitleMaxLength`), Indexierung entprellt und im Hintergrund,
`README.md` mit Funktionsüberblick, allen Tastenkürzeln, Link- und
Transklusionssyntax, Medien-Format und Anleitung zum Anpassen von
`src/data/bibleBooks.ts`.

**Tests:** `settings.test.ts` — Standardwerte, Migration fehlender Felder aus
älteren Konfigurationen. Dazu ein Lauf der gesamten Suite.

**Commit:** `docs: README und vollständiger Einstellungs-Tab`

---

## Was in diesem Projekt nicht gebaut wird

- **Feature 8** (`document-bible-view`, Bibelstellen im aktiven Dokument) —
  ausdrücklich sekundär, modular nachrüstbar.
- **Lokaler Vers-Graph** — Roadmap, rein konzeptionell.
- Andere Sprachen als Deutsch. Die Architektur hält sie offen
  (`LANGS`-Matrix, Alias-Listen), aktiv ist nur `X`.

---

## Bekannte Fallen aus dem Prototyp

Diese vier haben im Prototyp real zugeschlagen und stehen darum als eigene
Testfälle im Plan:

| Falle | Wirkung |
| --- | --- |
| Regex ohne `u`-Flag über Emoji | Surrogate-Paar zerbricht, **Bibeldatei wird beschädigt** |
| Einkapitel-Bücher | 5 Bücher gar nicht auffindbar |
| NFD-Ordnernamen unter macOS | Alle Umlaut-Bücher nicht auffindbar |
| `flex: 0 0 42px` ohne `min/max-width` | Spalte wächst, Lesespalte flattert |

Dazu zwei Verhaltensregeln, die im Prototyp nachgebessert werden mussten:
`ResizeObserver` ohne festgehaltene Referenz feuert nicht — in der ItemView
stattdessen `onResize()` benutzen. Und `click` folgt immer auf `mouseup`; das
Auswahlmenü darf nicht von der Reihenfolge beider Events abhängen.

---

## Nachtrag — was das Review vom 8. September 2026 geändert hat

Der Plan oben ist der Stand vor der Umsetzung; einige Dateinamen darin gibt es
so nicht (`ui/VersePopover.ts`, `editor/hideMarkerEmoji.ts` — daraus wurden
`ui/Popover.ts` und das Ausblenden im Codec). Wichtiger sind die Stellen, an
denen die Prüflisten abgehakt wurden, ohne dass die Sache stimmte:

| Was | Wie es sich zeigte |
| --- | --- |
| **Phase 3 · Markierungen** | `vault.process` verhinderte *verlorene* Schreibvorgänge, nicht *falsche*. Auswahlpositionen und Markierungsnummern stammen aus der gezeichneten Ansicht; hatte sich der Vers inzwischen geändert, zeigten sie auf fremden Text. Der erwartete Wortlaut reist jetzt mit — `core/highlightOps.applyToVerse`. |
| **Phase 6 · Live-Vorschau** | „Karte rendert in Leseansicht **und** Live-Preview“ war abgehakt, aber die Blockfassung warf `RangeError: Block decorations may not be specified via plugins`. Block-Dekorationen nimmt CodeMirror nur aus einem StateField entgegen. |
| **Phase 5 · Medien** | Der selbstgebaute, zeilenweise YAML-Leser sah nur, was er selbst geschrieben hätte. Gelesen wird jetzt mit Obsidians Parser; zeilenweise geschrieben wird weiterhin. |
| **Phase 4 · Index** | Der entprellte Pfad war von keinem Test je betreten worden — er braucht `window.setTimeout`, und das gab es im Node-Lauf nicht. Dort sass das Verdoppeln beim Umbenennen. |

Die Lehre daraus steht schon im README, aber sie gehört auch hierher: **eine
manuelle Prüfliste ist kein Beleg.** Was sich ohne Browser prüfen lässt, gehört
in die Suite — `EditorState` etwa braucht kein DOM, und damit ist auch die
CodeMirror-Erweiterung prüfbar.

---

## Nachtrag — was das zweite Review vom 8. September 2026 geändert hat

Das erste Review hat den Schreibpfad in die Bibeldateien abgesichert, und das
hält: sechs Rückbauten an den heikelsten Stellen wurden alle von je einem Test
gefangen, und vierzehn von Hand geschriebene Formen des Medien-Index gingen
ohne einen einzigen Verlust durch. Der Schaden sass woanders.

| Was | Wie es sich zeigte |
| --- | --- |
| **Einkapitel-Bücher** | In der Tabelle oben steht die Falle, und behoben war sie in `chapterFileName`. Vier weitere Stellen bauten `${book.name} ${chapter}` weiterhin von Hand zusammen: Link, Einbettungsanker, Frontmatter der Versnotiz — und die Erwähnungssuche, die `[[Obadja#5]]` gar nicht erst las. Fünf Bücher hatten tote Verweise in beide Richtungen. Jetzt gibt es `core/pathResolver.chapterAnchor`, und `core/einkapitelBuecher.test.ts` prüft alle fünf Wege an einer Stelle. |
| **`extractSnippet`** | `findMentions` hatte sein Quadrat abgelegt und einen Kommentar mit Messwerten darüber. Eine Schicht höher stand dasselbe Quadrat unangetastet: zwei Suchen nach `\r\n\r\n`, die in einer LF-Datei nie fündig werden und deshalb je Fundstelle über die ganze Datei laufen. 4 MB kosteten 32 Sekunden, in denen die Oberfläche stand. |
| **`arbeiteAb`** | `buildAll` und `MediaIndexManager.reload` haben je eine Laufnummer, weil zwei überlappende Läufe jede Erwähnung verdoppelten. Der entprellte Pfad hatte keine und hatte dasselbe Problem. Die Durchgänge werden jetzt gereiht statt verworfen — eine Laufnummer liesse hier Änderungen fallen. |
| **Erwähnungskarten** | Die Notizkarten gingen längst durch `MarkdownRenderer`, die Auszüge daneben nicht: dort stand `![[1. Mose 1#1-3]]` wörtlich. Der Grund war die Hervorhebung, die an Zeichenpositionen des Quelltextes hing. Sie geschieht jetzt auf beiden Seiten des Renderns — Fliesstext davor, Wiki-Link danach am fertigen `<a>`. |
| **Versnummern** | Das Kapitel wurde gegen `book.chapters` geprüft, der Vers gegen nichts. Ein `[[1. Mose 1#1-500000]]` legte eine halbe Million Einträge in den Index. |
| **Angefangene Frontmatter** | `bleibtLesbar` bewahrt, was vorher dastand — aber nur, wenn es vorher etwas gelesen hat. Eine Indexdatei, die mit `---` beginnt und den Abschluss vermissen lässt, gilt als „ohne Frontmatter“; der Einfüger setzte eine neue davor und schob die alte samt Einträgen in den Rumpf. |

Und eine Lehre, die über die einzelnen Befunde hinausgeht: **eine Grenze in
einem Leistungstest muss unter dem liegen, was der Fehler kostet.** Der Wächter
über `findMentions` verglich Verhältnisse (`< klein * 12`) und ging bei einem
Messwert von 1 ms auf 12 ms herunter — unter Last schlug er grundlos an. Der
erste Anlauf des Wächters über `extractSnippet` machte den umgekehrten Fehler:
er erlaubte das Fünffache, während das Quadrat nur das Vierfache kostet, und
war grün, als der Fehler zur Probe wieder eingebaut wurde. Beide messen jetzt
gegen eine feste Schranke mit belegtem Abstand nach beiden Seiten.

---

## Nachtrag — was das dritte Review vom 8. September 2026 geändert hat

Die beiden ersten Durchgänge waren dateiweise, und was sie ausgeleuchtet
haben, hält: der Schreibpfad in die Bibeldateien ist über alle 31 078 Verse
zeichengenau, und zwar jetzt am *originalen* Verstext gemessen und nicht mehr
an dem, was die geprüfte Funktion ohnehin liefert. Der Schaden sass eine Etage
höher — in den **Übergängen** zwischen Teilen, die je für sich richtig sind.

| Was | Wie es sich zeigte |
| --- | --- |
| **Der Entwurf im Studienbereich** | `sichereEntwurf` steigt bei einem Konflikt bewusst aus und meldet „der Entwurf bleibt stehen“. Gerufen wurde es aus `setVerse`, das danach den *neuen* Vers zeichnete — dort gab es die Karte nicht mehr, in der die Textarea sass. Das Feld verschwand, `refresh()` stieg von da an immer aus, und `dispose()` verlor den Text endgültig. Der einzige echte Datenverlust dieses Durchgangs, und er stand hinter einem Versprechen. |
| **`buildAll` × `arbeiteAb`** | Das zweite Review hat beide gegen *sich selbst* abgesichert — den einen mit einer Laufnummer, den anderen mit einer Reihe. Gegeneinander war keins von beidem geschützt. Eine während des Neuaufbaus gelöschte Notiz kam als Erwähnung zurück, eine geänderte verlor ihre Änderung. Das Fenster steht am echten Vault 211 ms offen. |
| **Zwei Leistungswächter über `findMentions`** | Mit dem zur Probe wieder eingebauten Quadrat lief der absolute in 267 ms *durch* und der Verhältnis-Wächter war in zwei von sechs Läufen grün. Beide sind durch eine feste Schranke bei 60 ms ersetzt, nachgeprüft in sechs Läufen mit dem Fehler (alle rot) und drei ohne (13–21 ms). |
| **Quick-Insert** | `this.stelle` wird synchron gesetzt, `this.verse` erst nach dem Dateizugriff. Wer die vorbelegte Stelle sofort mit `⇧↵` bestätigte, bekam einen leeren Zitatblock — ausgerechnet auf dem schnellsten Weg, für den die Vorbelegung da ist. |
| **Codeblöcke in der Live-Vorschau** | `![[…#v]]` in einem Zaun oder in Backticks wurde durch die Karte ersetzt, während die Leseansicht dort den Quelltext zeigt. Getroffen hat es den, der im Vault aufschreibt, wie die Syntax lautet. |
| **Das Pfad-Eingabefeld** | Es schrieb roh und liess erst den nächsten Start bereinigen. Ein hineinkopiertes `/Resources/Bibel` machte bis dahin jeden Kapitelpfad unbrauchbar — und ein Neustart reparierte es lautlos. |
| **Der Medien-Index** | Nur `modify` war registriert. Kam die Datei über eine Synchronisation herein, blieb der Bereich leer bis zum Neustart. Und als einziger Adapter suchte er nicht über beide Unicode-Schreibweisen. |
| **Die leere Ausschlussliste** | Keine Zeile Code war falsch; es fehlte eine Rückmeldung. Von 9458 Bibelstellen im Vault stammen 9356 aus einem OneNote-Import — 99 % Rauschen, und nichts sagte, dass es dafür einen Schalter gibt. |

Und drei Lehren, die über die einzelnen Befunde hinausgehen:

**Ein behobener Fehler hat Geschwister.** Nicht dieselbe Zeile ein zweites Mal,
sondern dieselbe Fehlvorstellung eine Schicht weiter. Die NFD-Lehre war in
`pathResolver`, `vaultAccess` und `noteManager` angekommen, in
`MediaIndexManager` nicht. Die Laufnummer war in `buildAll` und in `reload`
angekommen — dass zwei *verschiedene* Mechanismen sich kreuzen können, hat
niemand gefragt.

**Ein Wächter, der einmal grün ist, sagt nichts.** Der
Verhältnis-Wächter über `findMentions` fing den Fehler in zwei von drei
Läufen — isoliert wirkte er wie ein Beleg. Für jeden Zeitwächter in diesem
Projekt gilt: mindestens fünf Läufe, davon einige unter Last, und die Grenze
fest statt relativ.

**Was der Testharnisch nicht kann, wird nicht geprüft.** `addEventListener`
war in `fakedom` eine leere Attrappe. Alles, was an einem Ereignis hängt — die
Eingabetaste im Buchraster, die Tastenkürzel des Modals, das Ablegen auf dem
Medienbereich —, liess sich nur nachstellen. Ein Test, der den Rückruf selbst
nachbaut, prüft seine eigene Nachbildung. Seither merkt sich `El` die Zuhörer
und kann sie auslösen.

### Was dieser Durchgang nicht geprüft hat

Damit der nächste dort anfangen kann:

- **Das Plugin wurde nicht in Obsidian bedient.** Alles Sichtbare —
  Kartenfarben, das Ausblenden des Emoji im Reader, das Umschalten auf Reiter
  unter 650 px, die Menüpositionen — bleibt ungeprüft. Wer hier weitermacht,
  fängt mit einer Vault-Kopie an.
- **Ordner umbenennen und Ordner löschen.** `VaultVerseIndexer.events()`
  behandelt in `delete` und `rename` nur `datei instanceof TFile`; ein
  `TFolder`-Ereignis fällt durch. Ob Obsidian beim Löschen eines Ordners
  zusätzlich je Kind ein `delete` feuert, sagt weder `obsidian.d.ts` noch die
  Dokumentation. Feuert es nur für den Ordner, bleibt der ganze Inhalt im
  Index stehen. Ein `console.log` in einem Testvault beantwortet das in zwei
  Minuten — es ist die erste Frage für das nächste Review.
- **`styles.css`** (34 KB) und der Vergleich von `mockup.html` mit der
  Umsetzung. Kein einziger Blick.
