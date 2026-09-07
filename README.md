# Bible Study Companion

Ein Obsidian-Plugin, das die Lesart der JW Library in den eigenen Vault holt:
Bibeltext ohne Ablenkung, sechs Farben zum Markieren, und daneben alles, was
im Vault zu diesem einen Vers gehört.

Aktive Sprache ist **Deutsch (NWÜ)**. Die Architektur hält weitere Sprachen
offen; aktiv ist eine.

---

## Inhalt

- [Was das Plugin tut](#was-das-plugin-tut)
- [Voraussetzungen an den Vault](#voraussetzungen-an-den-vault)
- [Installation](#installation)
- [Die Bibel-Ansicht](#die-bibel-ansicht)
- [Markieren](#markieren)
- [Persönliches Studium](#persönliches-studium)
- [Medien](#medien)
- [Scripture-Karten](#scripture-karten)
- [Bibelstelle suchen und einfügen](#bibelstelle-suchen-und-einfügen)
- [Tastenkürzel](#tastenkürzel)
- [Befehle](#befehle)
- [Einstellungen](#einstellungen)
- [Bücher und Abkürzungen anpassen](#bücher-und-abkürzungen-anpassen)
- [Entwicklung](#entwicklung)
- [Nicht enthalten](#nicht-enthalten)

---

## Was das Plugin tut

```
┌─ Bibel ─────────────────────────────┬─ Persönliches Studium ──────┐
│  ‹  [ 1. Mose 49 ▾ ]  ›   🔍 …      │  1. Mose 49:14              │
├─────────────────────────────────────┼─────────────────────────────┤
│                                     │  ▾ NOTIZEN ZUM VERS      2  │
│  13   Sẹbulon wird am Meeresufer …  │  ┌───────────────────────┐  │
│                                     │  │ 📝 1Mo 49-14 ein …    │  │
│  14   Ịssachar ist ▓ein Esel mit▓   │  │ │ ein Esel mit …      │  │
│  📝2  starken Knochen, der sich …   │  │ Kein Schimpfwort. …   │  │
│                                     │  └───────────────────────┘  │
│  15   Er wird sehen, dass der …     │  ▾ ERWÄHNUNGEN IM VAULT  2  │
│  📝1                                │  ┌───────────────────────┐  │
│                                     │  │ 📄 Issachar war …     │  │
│  16   Dan wird als einer der …      │  │ … als „ein Esel mit   │  │
│                                     │  │ starken Knochen“      │  │
│                                     │  │ (1. Mose 49:14) …     │  │
│                                     │  │ [📍 Zeile 1] [↗ Tab]  │  │
│                                     │  └───────────────────────┘  │
│                                     │  ▾ MEDIEN ZUM VERS       1  │
│                                     │  [ Bildvorschau        ]    │
│                                     │  [ 📎 Medium hinzufügen ]   │
└─────────────────────────────────────┴─────────────────────────────┘
```

Ist die Spalte schmaler als 650 px, werden aus den zwei Spalten zwei Reiter —
Bibeltext in einer 300-Pixel-Spalte zu lesen wäre schlimmer als ein Umschalter.

---

## Voraussetzungen an den Vault

Die Bibeldateien liegen nach Büchern gegliedert:

```
Resources/Bibel/
├── 01 1. Mose/
│   ├── 1. Mose.md          ← Buchübersicht
│   ├── 1. Mose 1.md
│   └── … 1. Mose 50.md
├── 40 Matthäus/
│   └── Matthäus 1.md …
└── 31 Obadja/
    └── Obadja.md           ← Einkapitel-Buch: ohne Kapitelnummer
```

Jede Kapiteldatei nennt ihre Verse als sechsstufige Überschrift:

```markdown
# 1. Mose 49

[[1. Mose 48|← 1. Mose 48]] | [[1. Mose]] | [[1. Mose 50|1. Mose 50 →]]
***

###### 14
Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.

###### 15
Er wird sehen, dass der Ruheort gut und das Land lieblich ist.
```

Überschrift, Navigationszeile und Trenner stehen vor dem ersten `###### N` und
fallen dadurch von selbst weg.

**Zwei Eigenheiten**, die das Plugin berücksichtigt:

- **Einkapitel-Bücher** heissen im Vault wie das Buch selbst, ohne
  Kapitelnummer: `Obadja.md`, `Philemon.md`, `2. Johannes.md`,
  `3. Johannes.md`, `Judas.md`.
- **macOS legt Umlaute zerlegt ab.** `Könige` steht auf der Platte als `Ko` plus
  kombinierendes Trema. Jeder Pfad wird deshalb in beiden Schreibweisen
  gesucht.

---

## Installation

```bash
npm install
npm run deploy
```

Das baut das Plugin und kopiert `manifest.json`, `main.js` und `styles.css`
nach `/Users/yves/Documents/notes/.obsidian/plugins/bible-study-companion/`.
Ein anderes Ziel geht über die Umgebungsvariable:

```bash
OBSIDIAN_PLUGIN_DIR=/pfad/zum/vault/.obsidian/plugins/bible-study-companion npm run deploy
```

Danach in Obsidian unter *Einstellungen → Community-Plugins* aktivieren. Nach
jedem erneuten Deploy muss das Plugin **aus- und wieder eingeschaltet** werden —
Obsidian lädt `main.js` nur beim Start.

---

## Die Bibel-Ansicht

Öffnen über das Ribbon-Symbol 📖, den Befehl *Bibel öffnen* oder einen
Rechtsklick auf eine Bibeldatei im Dateibaum. **Rechtsklick auf das
Ribbon-Symbol** bietet die drei Öffnungsorte direkt an.

**Navigation**

- `‹` und `›` blättern kapitelweise und über Buchgrenzen hinweg — von
  1. Mose 50 nach 2. Mose 1, von Maleachi 4 nach Matthäus 1.
- Der Titel öffnet das **Buch- und Kapitelraster**, getrennt nach
  Hebräisch-Aramäischen und Christlichen Griechischen Schriften. Wird das
  Fenster schmal, schaltet es selbsttätig auf Kurznamen um; „Auto“, „Volle
  Namen“ und „Kurznamen“ lassen sich auch von Hand wählen. Das Suchfeld
  versteht `1mo`, `mat 24` oder `psalm` und springt bei Eingabetaste direkt.
- Die **Omnibox** springt an jede Stelle: `1Mo 49:14`, `gen 1:3`, `mt 24:14`.
  Der Vers rückt in die Mitte und blinkt kurz auf.

**Erkannte Schreibweisen** — überall, wo eine Bibelstelle eingegeben wird:

| Form | Beispiele |
| --- | --- |
| Voller Name | `1. Mose 49:14` · `Matthäus 24:14` |
| Kurzname | `1Mo 49:14` · `Mt 24:14` · `Apg 1:8` |
| Ohne Umlaut | `1koenige 8:27` · `matthaeus 24:14` |
| Fremdsprachig | `gen 1:1` · `genesis 1:1` · `revelation 21:3` |
| Teileingabe | `matth 24:14` · `offenb 21:3` |
| Trennzeichen | `49:14` · `49,14` · `49.14` · `49#14` |
| Bereich | `49:14-15` · `49:14, 15` · `1:1-3` |
| Ganzes Kapitel | `Psalm 23` |

---

## Markieren

Sechs Farben: **gelb, grün, blau, lila, orange, rot**.

Geschrieben wird direkt in die Kapiteldatei:

```markdown
###### 14
Ịssachar ist ==🔴 ein Esel mit starken Knochen==, der sich zwischen den beiden Satteltaschen hinlegt.
```

Im Reader ist das Emoji unsichtbar, es färbt nur. Beim Kopieren über das Menü
wird es entfernt.

> **Warum ein Emoji?** Obsidian kann öffentlich nur eine einzige
> Markierungsfarbe. Das Emoji trägt die Farbe im Text mit, ohne dass eine
> zweite Datei nötig wäre. Alles, was das Format kennt, liegt in
> `src/core/highlightCodec.ts` — liefert Obsidian eines Tages echte
> Farbmarkierungen, wird dort getauscht und der Bestand migriert.

**Drei Menüs**

| Auslöser | Inhalt |
| --- | --- |
| Klick auf die **Versnummer** | Notiz · Medium anhängen · JW Library ↗ · wol.jw.org ↗ · Link kopieren │ 6 Farben (ganzer Vers) |
| **Text markieren** | 6 Farben (Ausschnitt) │ Notiz aus Auswahl · Mit Quellenangabe kopieren |
| Klick auf eine **Markierung** | 6 Farben, aktuelle mit Ring │ Notiz zur Markierung · Entfernen |

Ein Klick auf die Verszeile wechselt nur den aktiven Vers — ohne Menü.

**Was bewusst abgelehnt wird:** eine Auswahl, die eine bestehende Markierung
schneidet. Verschachtelte `==` wären im Markdown nicht mehr eindeutig lesbar;
statt zu raten kommt eine Meldung.

Bereits von Hand gesetzte `==Text==` ohne Farbemoji bleiben unangetastet — sie
werden angezeigt, aber ein blosses Lesen schreibt sie nicht um.

---

## Persönliches Studium

Ein fortlaufender Strom, keine Reiter. Drei Abschnitte, jeder einklappbar.

### Notizen zum Vers

Liegen in `Notes/Bibelstudium/`. Der Dateiname beginnt mit der Bibelstelle und
trägt dahinter den Titel — den markierten Ausschnitt oder den Verstext:

```
Notes/Bibelstudium/
├── 1Mo 49-14 ein Esel mit starken Knochen.md
├── 1Mo 49-14 Ịssachar ist ein Esel mit starken Knochen, der….md
└── Mt 24-14 Weltweites Predigtwerk.md
```

Der Titelteil wird an der Wortgrenze gekürzt; die Höchstlänge ist einstellbar.
Bei Namensgleichheit kommt ` (2)` dazu.

Angelegt sieht eine Notiz so aus:

```markdown
---
verse: "[[1. Mose 49#14|1Mo 49:14]]"
highlight: "ein Esel mit starken Knochen"
---

> [!quote] 1. Mose 49:14 (NWÜ)
> Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den beiden Satteltaschen hinlegt.

```

`highlight` steht nur da, wenn die Notiz aus einer Markierung entstand. Die
Karte im Studienbereich nimmt dann den Farbton dieser Markierung an — und zwar
**live aus dem Bibeltext**: änderst du die Markierung von Rot auf Blau, färbt
sich die Karte mit.

Notizen lassen sich **an Ort und Stelle bearbeiten** (✏️): `⌘↵` speichert,
`Esc` verwirft. Wechselst du mit offenem Feld den Vers, wird gespeichert, nicht
verworfen. ↗ öffnet die Notiz als vollen Tab.

Auch Notizen **ohne Frontmatter** werden erkannt, sofern der Dateiname mit
einer Bibelstelle beginnt — etwa von Hand angelegte oder solche aus einem
Vorgänger-Plugin.

### Erwähnungen im Vault

Findet jede andere Notiz, die den Vers zitiert:

- Wiki-Links: `[[1. Mose 49#14]]`, `[[Richter 5#15|15]]`, `[[1. Mose 49#14-15]]`
- Fliesstext: `1Mo 49:14`, `1. Mose 49,14`, `1Mo 49:14-15`

Gezeigt wird der **Absatz um die Fundstelle** — nicht der Dateianfang und nicht
das Frontmatter. Die Bibelstelle darin ist hervorgehoben.

- `📍 Zeile X anspringen` öffnet die Datei mit dem Cursor auf der Zeile.
- `↗ In neuem Tab öffnen` öffnet sie als eigenen Tab.

Der Suchausdruck wird aus den Buchnamen der Datenbasis gebaut. Uhrzeiten
(`14:30`), Verhältnisse (`3:1`) und Seitenzahlen werden dadurch nicht
mitgeschleift. Ein Link ohne Vers (`[[1. Mose 49]]`) zählt nicht als Erwähnung
eines einzelnen Verses.

### Neben der Versnummer

Ein Abzeichen `📝 3` zeigt, wie viele Notizen und Erwähnungen es zu dem Vers
gibt. Ein Klick darauf öffnet den Studienbereich — in schmaler Ansicht wird
dabei umgeschaltet.

---

## Medien

Bilder, Audio und PDFs am Vers, **ohne dass dafür leere Notizen entstehen**.

Zwei Quellen laufen im Studienbereich zusammen:

1. **Der Medien-Index** `Resources/Bibel/Medien/medien-index.md`
2. **Einbettungen in Versnotizen** — ein `![[bild.png]]` erscheint zusätzlich,
   gekennzeichnet mit `AUS NOTIZ`

Der Index:

```markdown
---
media_attachments:
  "1Mo 49:14":
    - file: "Resources/Files/Gebiet Issachar.png"
      title: "Karte des Zuteilungsgebiets"
  "Mt 24:14":
    - file: "Resources/Files/predigtwerk.mp3"
      title: "Weltweiter Predigtbericht"
---
```

**Geschrieben wird nur durch Einfügen von Zeilen** — nie durch Neubau aus einer
geparsten Struktur. Kommentare, eigene Frontmatter-Felder, Reihenfolge und
Fliesstext darunter bleiben unangetastet. Von Hand darf ergänzt werden;
`1. Mose 49,14` trifft denselben Vers wie `1Mo 49:14`.

**Anhängen** über den Knopf *Medium hinzufügen*, über 📎 im Vers-Menü, oder
durch **Ziehen und Ablegen** auf den Medienbereich. Eine Datei aus Obsidians
Dateibaum wird nur verknüpft; eine Datei von aussen wird zuerst neben den
Medien-Index gelegt und dann verknüpft — Bestehendes wird nie überschrieben.

Bilder erscheinen als Vorschau, Audio und PDF als Symbolzeile. Eine im Vault
fehlende Datei zeigt einen Hinweis statt eines leeren Kastens.

---

## Scripture-Karten

Obsidian kann in `![[…]]` keinen Versbereich auflösen — es sucht eine
Überschrift namens „14-15“ und findet nichts. Das Plugin übernimmt solche
Einbettungen:

```markdown
![[1. Mose 49#14-15]]
```

wird zu:

```
┃ 📖 1. Mose 49:14, 15  NWÜ        📱 JW Library ↗   🌐 wol.jw.org ↗
┃ ¹⁴Ịssachar ist ein Esel mit starken Knochen, der sich zwischen den
┃ beiden Satteltaschen hinlegt. ¹⁵Er wird sehen, dass der Ruheort gut
┃ und das Land lieblich ist. …
```

Der Titel springt in den Bibelleser. Erkannt werden alle Schreibweisen:
`![[1. Mose 49#14-15]]`, `![[1Mo 49:14-15]]`, `![[Genesis 49#14-15]]`,
`![[Matthäus 24#14]]`.

**Nicht übernommen** werden Einbettungen ohne Versangabe: `![[1. Mose 49]]`
meint das ganze Kapitel und bleibt Obsidians eigene Einbettung. Gewöhnliche
Notizen, Bilder und Blockverweise ebenso.

Wird der Bereich am Kapitelende gekappt, richtet sich die Überschrift nach dem,
was tatsächlich gezeigt wird — die Karte verspricht nicht mehr, als sie liefert.
Markierungen erscheinen auf der Karte nicht; sie ist ein Zitat.

---

## Bibelstelle suchen und einfügen

`Alt+B` öffnet von überall im Vault die Suche. Ist im Editor bereits eine
Bibelstelle markiert, ist sie vorbelegt.

Das Modal zeigt die gelesene Stelle, den aufgelösten Dateipfad und eine
Vorschau des echten Verstextes. Vier Aktionen:

| Aktion | Kürzel | Ergebnis |
| --- | --- | --- |
| **Im Bibelleser öffnen** | `⌘G` / `Strg+G` | springt an die Stelle |
| **Als Link einfügen** | `↵` | `[[1. Mose 49#14\|1Mo 49:14, 15]]` |
| **Als Text-Zitat einfügen** | `⇧↵` | `> [!quote] 1. Mose 49:14, 15 (NWÜ)` … |
| **Als Einbettung einfügen** | `⌘↵` / `Strg+↵` | `![[1. Mose 49#14-15]]` |

Der **Link ankert auf dem Anfangsvers**, zeigt aber den ganzen Bereich — eine
Überschrift „14-15“ gibt es in der Datei nicht, Obsidians Navigation muss auf 14
zeigen. Die **Einbettung** schreibt den Bereich dagegen aus, denn die liest das
Plugin selbst.

Das Zitat stellt bei mehreren Versen die Nummern voran; bei einem einzelnen
wären sie Rauschen, die Quellenangabe steht ja darüber.

---

## Tastenkürzel

| Kürzel | Wirkung |
| --- | --- |
| `Alt+B` | Bibelstelle suchen / einfügen |
| `⌘G` · `Strg+G` | im Modal: im Bibelleser öffnen |
| `↵` | im Modal: als Link einfügen |
| `⇧↵` | im Modal: als Zitat einfügen |
| `⌘↵` · `Strg+↵` | im Modal: als Einbettung einfügen |
| `⌘↵` · `Strg+↵` | Notiz im Studienbereich speichern |
| `Esc` | Bearbeitung verwerfen, Menü oder Modal schliessen |

Alle Kürzel sind unter *Einstellungen → Tastenkürzel* änderbar.

---

## Befehle

| Befehl | Wirkung |
| --- | --- |
| `Bibel öffnen` | öffnet die Bibel-Ansicht |
| `Bibelstelle suchen / einfügen` | öffnet das Modal (`Alt+B`) |
| `Markierte Bibelstelle in der Bibel öffnen` | nur aktiv, wenn die Auswahl eine Stelle ist |
| `Markierungen im Bibelordner zählen` | Bericht nach Farben, weist `==Text==` ohne Emoji gesondert aus |

---

## Einstellungen

| Einstellung | Vorgabe |
| --- | --- |
| Bibelsprache | `Deutsch (X)` |
| Standard-Öffnungsort | Rechte Seitenleiste |
| Bibel-Ordnerpfad | `Resources/Bibel` |
| Studiennotizen-Ordnerpfad | `Notes/Bibelstudium` |
| Medien-Indexpfad | `Resources/Bibel/Medien/medien-index.md` |
| Maximale Titellänge einer Versnotiz | 60 Zeichen |

Unbrauchbare Werte fallen auf die Vorgabe zurück, statt die Ansicht später mit
einem undefinierten Pfad scheitern zu lassen. Eine ältere Konfiguration verliert
nach einem Update keine Felder.

---

## Bücher und Abkürzungen anpassen

Alle 66 Bücher stehen in **`src/data/bibleBooks.ts`** — der einzigen Datei mit
Buchdaten. Die Logik liest nur, sie kennt keine Buchnamen.

```typescript
{ number: 1, name: "1. Mose", shortName: "1Mo", folder: "01 1. Mose",
  chapters: 50, testament: "OT", category: "pentateuch",
  abbreviations: ["1mo", "1.mo", "1mose", "gen", "genesis"] },
```

Ein eigenes Kürzel ergänzt man einfach in `abbreviations` (kleingeschrieben)
und baut neu. Die Suche normalisiert ohnehin: Umlaute, Punkte, Leerzeichen und
Gross-/Kleinschreibung sind egal — `1kö`, `1koe`, `1Koenige` und `1. KÖNIGE`
treffen dasselbe Buch.

Ein Netz liegt darunter: `bibleBooks.test.ts` prüft, dass es 66 Bücher sind,
die Nummern lückenlos laufen, kein Kürzel doppelt vergeben ist, jedes Buch über
jeden seiner Aliase gefunden wird und die Kapitel sich auf **1189** summieren.

---

## Entwicklung

```bash
npm test          # gesamte Suite
npm run test:watch
npm run build     # Typprüfung und Bundle
npm run dev       # Bundle im Beobachtungsmodus
npm run deploy    # bauen und in den Vault kopieren
```

### Aufbau

```
src/
├── core/        reine Logik — kein Obsidian, hier liegen die Tests
├── data/        die 66 Bücher
├── views/       Bibel-Ansicht, Studienbereich, Buchraster
├── modals/      Quick-Insert
├── indexers/    Vault-Index, Medien-Index
├── obsidian/    dünne Adapter für Vault-Zugriff
├── render/      Scripture-Karten
├── settings/    Einstellungs-Tab
└── ui/          Kontextmenü-Leiste
```

**Der Kern kennt Obsidian nicht.** Obsidians API lässt sich in Vitest nicht
laden, ohne den halben Editor zu mocken; Fachlogik, die direkt dagegen schreibt,
ist nicht mehr prüfbar. Faustregel: was etwas *entscheidet* (parsen, benennen,
umformen, eine URL bauen), gehört nach `core/` und bekommt einen Test; was nur
*bewegt* (Datei lesen, DOM anhängen), bleibt Adapter.

Zwei Tests wachen darüber:

- `architecture.test.ts` schlägt fehl, sobald in `src/core/` oder `src/data/`
  ein `from "obsidian"` auftaucht. Reine Typimporte bleiben erlaubt — sie
  werden wegkompiliert.
- `bundle.test.ts` prüft das **gebaute** Artefakt: lädt als CommonJS, erbt von
  `Plugin`, bündelt Obsidian nicht ein, und hält fest, welche Obsidian-Namen
  überhaupt benutzt werden — statisch aus dem Bundle *und* zur Laufzeit, weil
  keine der beiden Quellen allein genügt.

### Tests gegen den echten Vault

Drei Dateien prüfen nicht gegen erfundene Beispiele, sondern gegen die
Wirklichkeit. Ohne Vault überspringen sie sich; ein anderer Ort geht über
`VAULT_PATH=/pfad npm test`.

| Datei | Prüft |
| --- | --- |
| `vaultIntegrity.test.ts` | alle **1189 Kapitel** lösen auf und liefern Verse; Markieren und Entfernen stellt jeden der 33 Verse von 1. Mose 49 zeichengenau wieder her |
| `mentionScanner.vault.test.ts` | findet **71 Bibelstellen in 47 Notizen**, alle gültig, alle mit brauchbarem Auszug |
| `writeRoundtrip.test.ts` | schreibt wirklich auf die Platte (auf einer **Kopie**) und liest zurück: das Emoji bleibt ein einzelnes Zeichen, `Ịssachar` und `Sẹbulon` bleiben heil |

---

## Nicht enthalten

Bewusst ausserhalb dieses Projekts:

- **Begleit-Panel „Bibelstellen im Dokument“** — ein Seitenleisten-Panel, das
  das gerade offene Dokument nach Bibelstellen absucht. Modular nachrüstbar.
- **Lokaler Vers-Graph** — ein Beziehungsgraph um einen einzelnen Vers.
  Konzeptionell erfasst, nicht gebaut.
- **Weitere Sprachen** — die Matrix in `src/core/languageService.ts` und die
  Alias-Listen halten sie offen; aktiv ist Deutsch.
