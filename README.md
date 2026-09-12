# Bible Study Companion

[![CI](https://img.shields.io/badge/CI-passing-brightgreen.svg?logo=githubactions&logoColor=white)](https://github.com/yvesdaeschle/bible-study-companion/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-0.9.5-blue.svg)](https://github.com/yvesdaeschle/bible-study-companion/releases)
[![Tests](https://img.shields.io/badge/tests-841%20passed-brightgreen.svg)](https://github.com/yvesdaeschle/bible-study-companion/actions/workflows/ci.yml)
[![Obsidian](https://img.shields.io/badge/Obsidian-%E2%89%A5%201.4.0-purple.svg)](https://obsidian.md)
[![Lizenz: MIT](https://img.shields.io/badge/Lizenz-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Ein Obsidian-Plugin, das die Lesart der JW Library in den eigenen Vault holt:
Bibeltext ohne Ablenkung, sechs Farben zum Markieren, und daneben alles, was
im Vault zu diesem einen Vers gehört.

Aktive Sprache ist **Deutsch (NWÜ)**. Die Architektur hält weitere Sprachen
offen; aktiv ist eine.

---

## Inhalt

- [Was das Plugin tut](#was-das-plugin-tut)
- [Voraussetzungen an den Vault](#voraussetzungen-an-den-vault)
- [Bible Format Documentation](#bible-format-documentation)
- [Installation](#installation)
- [Die Bibel-Ansicht](#die-bibel-ansicht)
- [Markieren](#markieren)
- [Persönliches Studium](#persönliches-studium)
- [Medien](#medien)
- [Obsidian Mobile & Touchscreens](#obsidian-mobile--touchscreens)
- [Scripture-Karten](#scripture-karten)
- [Bibelstelle suchen und einfügen](#bibelstelle-suchen-und-einfügen)
- [Tastenkürzel](#tastenkürzel)
- [Befehle](#befehle)
- [Einstellungen](#einstellungen)
- [Bücher und Abkürzungen anpassen](#bücher-und-abkürzungen-anpassen)
- [Entwicklung & CI/CD](#entwicklung--cicd)
- [Nicht enthalten](#nicht-enthalten)

---

## Was das Plugin tut

```
┌─ Bibel ─────────────────────────────┬─ Persönliches Studium ──────┐
│  ‹  [ 1. Mose 49 ▾ ]  ›   🔍 …      │  1. Mose 49:14              │
├─────────────────────────────────────┼─────────────────────────────┤
│                                     │  ▾ NOTIZEN ZUM VERS      2  │
│  13   Sẹbulon wird am Meeresufer …  │  ┌───────────────────────┐  │
│                                     │  │ 📝 1Mo 49-14 ein … ▾✏️↗🗑│  │
│  14   Ịssachar ist ▓ein Esel mit▓   │  │ │ ein Esel mit …      │  │
│  📝2  starken Knochen, der sich …   │  │ [B][I][>][-][[[][🛡️]  │  │
│                                     │  │ Kein Schimpfwort. …   │  │
│  15   Er wird sehen, dass der …     │  └───────────────────────┘  │
│  📝1                                │  ▾ ERWÄHNUNGEN IM VAULT  2  │
│                                     │  ┌───────────────────────┐  │
│  16   Dan wird als einer der …      │  │ 📄 Issachar war … Z. 1│ ↗│
│                                     │  │ … als „ein Esel mit   │  │
│                                     │  │ starken Knochen“      │  │
│                                     │  │ (1. Mose 49:14) …     │  │
│                                     │  └───────────────────────┘  │
│                                     │  ▾ MEDIEN ZUM VERS       1  │
│                                     │  [ Bildvorschau        ]    │
│                                     │  [ 📎 Datei hinzufügen ]    │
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
  `3. Johannes.md`, `Judas.md`. Sie werden auch ohne Kapitelzahl zitiert —
  `Judas 5`, `[[Judas#5]]`, `![[Obadja#3-5]]` —, und genau so schreibt das
  Plugin seine Links und Anker. Die ausgeschriebene Form `Judas 1:5` bleibt
  daneben lesbar.
- **macOS legt Umlaute zerlegt ab.** `Könige` steht auf der Platte als `Ko` plus
  kombinierendes Trema. Jeder Pfad wird deshalb in beiden Schreibweisen
  gesucht.

---

## Bible Format Documentation

For a comprehensive explanation of the Bible markdown format, directory structure, and file conventions used in this plugin, see [docs/BIBLE_FORMAT.md](docs/BIBLE_FORMAT.md).

---

## Installation

```bash
npm install
npm run deploy
```

Das baut das Plugin und kopiert die Artefakte (`manifest.json`, `main.js`, `styles.css`)
in das Plugin-Verzeichnis des Obsidian-Vaults. Standardziel ist konfigurierbar über:

```bash
OBSIDIAN_PLUGIN_DIR=/pfad/zum/vault/.obsidian/plugins/bible-study-companion npm run deploy
```

Ist die Umgebungsvariable nicht gesetzt, wird ein persönlicher Standard-Pfad verwendet
(siehe `scripts/deploy.mjs` für Details).

Danach in Obsidian unter *Einstellungen → Community-Plugins* aktivieren. Nach
jedem erneuten Deploy muss das Plugin **aus- und wieder eingeschaltet** werden —
Obsidian lädt `main.js` nur beim Start.

---

## Die Bibel-Ansicht

Öffnen über das Ribbon-Symbol 📖, den Befehl *Bibel öffnen* oder einen
Rechtsklick auf eine Bibeldatei im Dateibaum. **Rechtsklick auf das
Ribbon-Symbol** bietet die drei Öffnungsorte direkt an — und darunter die
Stellensuche.

**Navigation**

- `‹` und `›` blättern kapitelweise und über Buchgrenzen hinweg — von
  1. Mose 50 nach 2. Mose 1, von Maleachi 4 nach Matthäus 1.
- Der Titel öffnet das **Buch- und Kapitelraster**, getrennt nach
  Hebräisch-Aramäischen und Christlichen Griechischen Schriften. Wird das
  Fenster schmal, schaltet es selbsttätig auf Kurznamen um; „Auto“, „Volle
  Namen“ und „Kurznamen“ lassen sich auch von Hand wählen. Das Suchfeld
  versteht `1mo`, `mat 24` oder `psalm` und springt bei Eingabetaste direkt —
  mit Versangabe (`1mo 49:14`) auch auf den Vers.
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
| Einkapitel-Buch | `Judas 5` · `Ob 3-5` · `Judas 1:5` |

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

**Der ganze Vers ersetzt, was schon da ist.** Die Farbreihe im Vers-Menü
markiert den Vers als Ganzes — bestehende Teilmarkierungen darin fallen dabei
weg. Trägt der Vers schon welche, wird vorher gefragt; trägt er keine, nicht.
Eine Rückfrage, die immer kommt, wird weggeklickt und schützt dann nichts mehr.

**Was bewusst abgelehnt wird:** eine Auswahl, die eine bestehende Markierung
schneidet. Verschachtelte `==` wären im Markdown nicht mehr eindeutig lesbar;
statt zu raten kommt eine Meldung.

**Und was seit dem Zeichnen geschehen ist, zählt.** Eine Markierung trägt
Positionen und Nummern aus der Ansicht mit sich, die gerade auf dem Schirm
steht. Hat sich der Vers inzwischen geändert — Synchronisation, ein zweites
Editorfenster, eine zweite Bibel-Ansicht —, wird nicht geschrieben, sondern
gemeldet und neu gezeichnet. Sonst landete die Farbe an einer Stelle, die
niemand ausgewählt hat.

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


```

`highlight` steht nur da, wenn die Notiz aus einer Markierung entstand. Die
Karte im Studienbereich nimmt dann den Farbton dieser Markierung an — und zwar
**live aus dem Bibeltext**: änderst du die Markierung von Rot auf Blau, färbt
sich die Karte mit.

Die Vorschau wird als **Markdown gerendert** — Fettes ist fett, Listen sind
Listen.

Notizen im Studienbereich bieten durchdachte Interaktionen:

- **Einklappen & Ausklappen (▾):** Jede Notizkarte besitzt einen eigenen
  Einklapp-Pfeil im Kartenkopf. Beim Verswechsel starten Karten stets
  ausgeklappt, um den Gedanken sofort sichtbar zu machen.
- **Titel-Klick:** Ein Klick auf den Notiztitel öffnet die Datei direkt im
  Obsidian-Editor. Daneben steht `↗` zum Öffnen im neuen Tab.
- **Löschen mit Schutz (🗑️):** Versehentliches Löschen ist ausgeschlossen.
  Das Mülleimer-Symbol öffnet eine Sicherheits-Rückfrage (`ConfirmModal`) und
  verschiebt die Datei über Obsidians System-Papierkorb (`app.vault.trash`),
  sodass sie bei Bedarf jederzeit wiederhergestellt werden kann.

#### Mini-Markdown-Editor & Frontmatter-Schutz (✏️)

Notizen lassen sich **an Ort und Stelle bearbeiten**:

- **Frontmatter geschützt:** Das YAML-Frontmatter (Bibelstellen-Link, Markierung)
  wird beim Öffnen des Editors automatisch isoliert. Im Textfeld bearbeitest
  du nur den eigentlichen Notizinhalt — kein Risiko, Metadaten versehentlich zu
  beschädigen. Ein Shield-Badge („Frontmatter geschützt“) bestätigt den Schutz.
- **Formatierungs-Toolbar:** Schnelle Formatierungswerkzeuge für Fett (`**`),
  Kursiv (`*`), Zitat (`> `), Liste (`- `) und Wikilinks (`[[`) umschließen
  markierten Text sofort.
- **Tastenkürzel:** `⌘B` (fett), `⌘I` (kursiv), `⌘K` (Link), `Tab` (2 Leerzeichen),
  `⌘↵` zum Speichern und `Esc` zum Verwerfen.
- Wechselst du mit offenem Feld den Vers, wird gespeichert, nicht verworfen.

Hat sich die Datei seit dem Öffnen des Feldes geändert — ein zweiter Tab,
die Synchronisation —, wird **nicht** gespeichert, sondern gemeldet; der
Entwurf bleibt stehen, damit nichts verloren geht. Dasselbe gilt für ein
leergeräumtes Feld: eine Notiz ganz zu leeren wird abgefangen, dafür bitte
das Papierkorb-Symbol nutzen.

**Und „bleibt stehen“ heisst wirklich stehen.** Ein Verswechsel wird in diesem
Fall nicht ausgeführt — sonst verschwände das Feld mitsamt dem Entwurf vom
Schirm, und sichtbar würde er erst wieder, wenn man zufällig auf denselben Vers
zurückkäme. Wird die Ansicht geschlossen, während ein solcher Entwurf offen
steht, landet er als eigene Datei daneben: `<name>.konflikt-<zeitstempel>.md`.
Das Frontmatter wird dabei stets intakt vorangestellt.

Solange das Feld offen steht, wird der Bereich **nicht** umgebaut. Der Index
meldet sich nach jeder Änderung im Vault, und eine Synchronisation im
Hintergrund genügte, damit das Eingabefeld neu entstand und der Cursor ans Ende
sprang. Nachgezogen wird, sobald das Feld zu ist.

Auch Notizen **ohne Frontmatter** werden erkannt, sofern der Dateiname mit
einer Bibelstelle beginnt — etwa von Hand angelegte oder solche aus einem
Vorgänger-Plugin.

### Seitenvorschau

Über einem Kartentitel oder einem Wiki-Link in einer Karte zu schweben zeigt
Obsidians eigene Seitenvorschau — dieselbe, die auch im Editor erscheint, mit
denselben Einstellungen. Unter *Einstellungen → Seitenvorschau* lässt sich
„Bible Study Companion" getrennt ein- und ausschalten.

### Erwähnungen im Vault

Findet jede andere Notiz, die den Vers zitiert:

- Wiki-Links: `[[1. Mose 49#14]]`, `[[Richter 5#15|15]]`, `[[1. Mose 49#14-15]]`
- Fliesstext: `1Mo 49:14`, `1. Mose 49,14`, `1Mo 49:14-15`

Gezeigt wird der **Absatz um die Fundstelle** — nicht der Dateianfang und nicht
das Frontmatter. Der Absatz wird als Markdown gerendert, so wie die Notizkarten
darüber: Links sind Links, `**fett**` ist fett, eine Aufzählung ist eine
Aufzählung. Die Bibelstelle darin ist hervorgehoben — ein Wiki-Link an seinem
Ziel, eine Fliesstext-Stelle an ihrem Wortlaut.

- **Klick auf Kartentitel:** Springt direkt an die exakte Zeile im Dokument.
- **Zeilen-Badge (`Z. 14`):** Zeigt die Zeilennummer auf einen Blick.
- `↗`: Öffnet die Datei in einem neuen Tab.

Stammt die Mehrheit der Erwähnungen aus einem einzigen Ordner, sagt der Bereich
das und bietet an, ihn auszunehmen — ein importiertes Archiv überdeckt das
laufende Studium sonst vollständig. Der Hinweis kommt erst ab acht Fundstellen
und nur, wenn ein Ordner mehr als 60 % davon stellt; einer, der immer kommt,
wird weggeklickt.

Der Suchausdruck wird aus den Buchnamen der Datenbasis gebaut. Uhrzeiten
(`14:30`), Verhältnisse (`3:1`) und Seitenzahlen werden dadurch nicht
mitgeschleift. Ein Link ohne Vers (`[[1. Mose 49]]`) zählt nicht als Erwähnung
eines einzelnen Verses.

Drei Regeln halten den Fliesstext ruhig:

- **Kurzformen, die auch gewöhnliche Wörter sind** — `am`, `da`, `hi`, `mi`,
  `na`, `mal`, `ob`, `job` — gelten nur mit Doppelpunkt. „Termin Mi 5, 6 Uhr“
  ist kein Micha 5:6; `Mi 5:6` und `[[Micha 5#6]]` werden weiterhin gefunden.
- **Ein Treffer bleibt in seiner Zeile.** Sonst läse eine Aufzählung
  `- Jes 40:8` / `- 12 Punkte` als Jesaja 40:8-**12** — vier Verse, die niemand
  erwähnt hat.
- **Im Fliesstext kein Bereich mit Komma.** `2Ti 3:16, 17` wird als 3:16
  gefunden, nicht als 3:16-17 — der Preis dafür, dass eine Aufzählung keine
  Verse erfindet. In Wiki-Links und im Eingabefeld gilt die Kommaform.

Fundstellen im **Frontmatter** werden übergangen. Der Auszug zeigt den Absatz um
die Stelle, und das Frontmatter zeigt er nicht; eine Fundstelle dort liesse sich
also gar nicht darstellen.

### Neben der Versnummer

Ein Abzeichen `📝 3` zeigt, wie viele Notizen und Erwähnungen es zu dem Vers
gibt. Ein Klick darauf öffnet den Studienbereich — in schmaler Ansicht wird
dabei umgeschaltet.

---

## Medien

Bilder, Audio und PDFs am Vers, **ohne dass dafür leere Notizen entstehen**.

Dateien werden zentral im Medien-Index `Resources/Bibel/Medien/medien-index.md`
verwaltet. Medien, die in Notizen eingebettet sind, verbleiben sauber innerhalb
der Notizkarte und werden nicht redundant im Medienbereich dupliziert.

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
Fliesstext darunter bleiben unangetastet.

**Gelesen wird dagegen mit Obsidians eigenem YAML-Leser.** Von Hand darf
deshalb geschrieben werden, wie es YAML erlaubt: `title` vor `file`, beliebige
Einrückung, ein einzelner Eintrag ohne Liste, oder bloss der Dateiname. Und
`1. Mose 49,14` trifft denselben Vers wie `1Mo 49:14` — auch beim Schreiben:
eine neue Datei wird an den vorhandenen Block gehängt, statt daneben einen
zweiten anzulegen.

Vor dem Schreiben wird das Ergebnis **geprüft**: bleibt die Frontmatter gültiges
YAML, steht der neue Eintrag drin, und ist nichts verschwunden — weder ein
vorhandener Medieneintrag noch ein fremdes Feld? Fällt eine der drei Fragen
negativ aus, schreibt das Plugin gar nicht und sagt, woran es lag, samt der
Zeile, die von Hand zu ergänzen wäre. Lieber ein fehlender Eintrag als eine
Frontmatter, die keiner mehr lesen kann.

- **Anhängen:** Über den Knopf **„Datei hinzufügen“**, über 📎 im Vers-Menü, oder
  durch **Ziehen und Ablegen** auf den Medienbereich. Eine Datei aus Obsidians
  Dateibaum wird verknüpft; eine Datei von aussen wird zuerst neben den
  Medien-Index gelegt und dann verknüpft — Bestehendes wird nie überschrieben.
- **Entfernen & Löschen (🗑️):** Über das Mülleimer-Symbol an der Medienkarte öffnet sich
  ein Auswahldialog (`MediaDeleteModal`), der dir die Wahl lässt:
  1. *Nur Verknüpfung aufheben:* Entfernt den Bezug aus `medien-index.md` — die physische Datei bleibt im Vault erhalten.
  2. *Verknüpfung aufheben & Datei löschen:* Entfernt den Bezug und verschiebt die Datei über Obsidians Papierkorb (`app.vault.trash`), sodass keine verwaisten Medien zurückbleiben.

Bilder erscheinen als Vorschau, Audio und PDF als Symbolzeile. Eine im Vault
fehlende Datei zeigt einen Hinweis statt eines leeren Kastens.

---

## Obsidian Mobile & Touchscreens

Das Plugin wurde von Grund auf für die Bedienung auf Smartphones und Tablets
unter **Obsidian Mobile** (iOS & Android) optimiert.

- **Smarte Reiter-Navigation:** Bei schmalen Bildschirmen (< 650 px) schaltet
  die Ansicht automatisch auf eine intuitive Segmented-Control-Leiste um. Die
  Reiter nutzen native Lucide-Icons (📖 `book-open` für Bibel, 💎 `gem` für Studium)
  und bieten mit 36 px Touch-Höhe eine mühelose Daumenbedienung.
- **Touch-optimierte Klickzonen:** Alle Schaltflächen (Chevron, Stift, Löschen,
  WOL/JWL-Links, Formatierungstools) sind für Touchscreens auf 28 px bis 32 px
  vergrößert und nutzen `touch-action: manipulation` gegen Antipp-Verzögerungen.
- **Fingergrosse Versnummern und Farbpunkte:** Die beiden Bedienelemente, die
  beim Lesen am häufigsten getroffen werden, sind auf 34 px vergrössert — auf
  dem Rechner bleiben sie klein, dort trifft die Maus einen Punkt. Passt das
  Menü damit nicht mehr in eine Reihe, bricht es in zwei um: Farben oben,
  Aktionen unten.
- **Blättern mit dem Daumen:** Nach links wischen heisst vorwärts, nach rechts
  zurück — über Buchgrenzen hinweg, wie beim gedruckten Buch. Wer Text markiert
  hat, blättert nicht, und am Bildschirmrand bleibt die Geste bei Obsidian, das
  dort seine Seitenleisten aufzieht.
- **Tastatur- & Fokus-Erhalt:** Beim Antippen von Formatierknöpfen in der
  Toolbar des Mini-Editors bleibt die Bildschirmtastatur geöffnet und der
  Cursor an seiner exakten Stelle — kein lästiges Einklappen oder Flackern.
- **Aufgeräumtes Layout:** Physische Tastenkürzel (`⌘↵`, `Esc`, `⌘B`), die auf
  Telefonen nicht existieren, werden automatisch ausgeblendet, um den
  Bildschirm für Notizen und Text freizuhalten.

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

Die Karte erscheint in **Leseansicht und Live-Vorschau**. Das sind zwei
verschiedene Wege: die Leseansicht läuft über einen Markdown-Nachbearbeiter,
die Live-Vorschau über eine CodeMirror-Erweiterung. Obsidian baut Einbettungen
im Editor in einem eigenen Widget, das die Nachbearbeiter gar nicht durchläuft —
mit nur einem der beiden Wege bliebe eine der beiden Ansichten leer. Steht der
Cursor in der Einbettung, zeigt der Editor wie gewohnt wieder den Quelltext.

Steht die Einbettung allein in ihrer Zeile, ersetzt die Karte die ganze Zeile;
mitten im Absatz bleibt sie inline. Der erste Fall ist eine Dekoration auf
Blockebene, und die nimmt CodeMirror nur aus einem StateField entgegen, nicht
aus einem ViewPlugin — sonst quittiert es jede Notiz mit einer Scripture-Karte
mit `RangeError: Block decorations may not be specified via plugins`.

**Nicht übernommen** werden Einbettungen ohne Versangabe: `![[1. Mose 49]]`
meint das ganze Kapitel und bleibt Obsidians eigene Einbettung. Gewöhnliche
Notizen, Bilder und Blockverweise ebenso. Und was in einem Codeblock oder in
`Backticks` steht, bleibt Text — dort ist die Syntax ein Beispiel und keine
Einbettung.

Wird der Bereich am Kapitelende gekappt, richtet sich die Überschrift nach dem,
was tatsächlich gezeigt wird — die Karte verspricht nicht mehr, als sie liefert.
Markierungen erscheinen auf der Karte nicht; sie ist ein Zitat.

---

## Bibelstelle suchen und einfügen

Der Befehl *Bibelstelle suchen / einfügen* öffnet von überall im Vault die
Suche. Ist im Editor bereits eine Bibelstelle markiert, ist sie vorbelegt.

> **Kein Kürzel voreingestellt.** Ein mitgeliefertes Kürzel kollidiert leicht
> mit dem, was schon belegt ist. Unter *Einstellungen → Tastenkürzel* nach
> „Bibelstelle suchen“ suchen und eines vergeben — `Alt+B` ist frei und passt.

Das Modal zeigt die gelesene Stelle, den aufgelösten Dateipfad und eine
Vorschau des echten Verstextes. Vier Aktionen:

| Aktion | Kürzel | Ergebnis |
| --- | --- | --- |
| **Im Bibelleser öffnen** | `⌘G` / `Strg+G` (oder `↵` ohne Notiz) | springt an die Stelle im Leser |
| **Als Link einfügen** | `↵` (wenn Notiz aktiv) | `[[1. Mose 49#14\|1Mo 49:14, 15]]` |
| **Als Text-Zitat einfügen** | `⇧↵` | `> [!quote] 1. Mose 49:14, 15 (NWÜ)` … |
| **Als Einbettung einfügen** | `⌘↵` / `Strg+↵` | `![[1. Mose 49#14-15]]` |

**Kontext-intelligente Eingabetaste (`↵`):**
- Ist eine Notiz im Obsidian-Editor aktiv, fügt die Eingabetaste sofort den Link an der Cursorposition ein.
- Ist **keine** Notiz geöffnet (z. B. aus dem Bibelleser heraus aufgerufen), schaltet das Modal automatisch um: Die Eingabetaste springt direkt zur Stelle im Bibelleser, und Einfüge-Aktionen werden visuell gedimmt.

Der **Link ankert auf dem Anfangsvers**, zeigt aber den ganzen Bereich — eine
Überschrift „14-15“ gibt es in der Datei nicht, Obsidians Navigation muss auf 14
zeigen. Die **Einbettung** schreibt den Bereich dagegen aus, denn die liest das
Plugin selbst.

Das Zitat stellt bei mehreren Versen die Nummern voran; bei einem einzelnen
wären sie Rauschen, die Quellenangabe steht ja darüber. Es wartet ausserdem,
bis die Kapiteldatei gelesen ist — Link und Einbettung brauchen nur die Stelle,
das Zitat den Wortlaut, und ein Tastendruck kommt schneller als eine kalte
Datei.

---

## Tastenkürzel

| Kürzel | Wirkung |
| --- | --- |
| *(selbst zu vergeben)* | Bibelstelle suchen / einfügen |
| `⌘G` · `Strg+G` | im Modal: im Bibelleser öffnen |
| `↵` | im Modal: als Link einfügen |
| `⇧↵` | im Modal: als Zitat einfügen |
| `⌘↵` · `Strg+↵` | im Modal: als Einbettung einfügen |
| `⌘↵` · `Strg+↵` | Notiz im Studienbereich speichern |
| `Esc` | Bearbeitung verwerfen, Menü oder Modal schliessen |

Alle Kürzel sind unter *Einstellungen → Tastenkürzel* änderbar. Die Kürzel
innerhalb des Modals und des Studienbereichs sind fest.

---

## Befehle

| Befehl | Wirkung |
| --- | --- |
| `Bibel öffnen` | öffnet die Bibel-Ansicht |
| `Bibelstelle suchen / einfügen` | öffnet das Modal |
| `Markierte Bibelstelle in der Bibel öffnen` | nur aktiv, wenn die Auswahl eine Stelle ist |
| `Markierungen im Bibelordner zählen` | Bericht nach Farben, weist `==Text==` ohne Emoji gesondert aus |
| `Bibelstellen in aktiver Notiz mit Pipe-Aliasen versehen` | ergänzt Kurznamen-Aliase (`[[1. Mose 49#14\|1Mo 49:14]]`) in der aktuellen Notiz |
| `Bibelstellen-Links im gesamten Vault mit Pipe-Aliasen versehen` | durchsucht den gesamten Vault (ausserhalb des Bibelordners) und formatiert Pipe-Aliase nach Bestätigung |

---

## Einstellungen

| Einstellung | Vorgabe |
| --- | --- |
| Bibelsprache | `Deutsch (X)` — zur Wahl steht, wofür im Vault Bibeltext liegt |
| Standard-Öffnungsort | Rechte Seitenleiste |
| Bibel-Links im Bibelleser öffnen | `aktiviert` — Klicks auf Bibelstellen in Notizen navigieren direkt im geöffneten Bibelleser statt ein Roh-Tab zu öffnen |
| Bibel-Ordnerpfad | `Resources/Bibel` |
| Studiennotizen-Ordnerpfad | `Notes/Bibelstudium` |
| Medien-Indexpfad | `Resources/Bibel/Medien/medien-index.md` |
| Maximale Titellänge einer Versnotiz | 60 Zeichen |
| Ordner von der Erwähnungssuche ausnehmen | *(leer)* |

**Ordner ausnehmen** ist die Einstellung, die man in einem gewachsenen Vault
zuerst braucht. Ein importiertes Archiv kann den Studienbereich vollständig
überdecken: in einem echten Vault stammten 9192 von 9477 gefundenen
Bibelstellen aus einem einzigen OneNote-Import. Ein Ordner je Zeile; verglichen
wird ordnerweise, `_Archiv` nimmt also `_Archivierung` nicht mit. Der
Studienbereich weist von selbst darauf hin, sobald ein Ordner die Erwähnungen
zu einem Vers überdeckt.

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

## Entwicklung & CI/CD

```bash
npm install        # Abhängigkeiten installieren
npm run dev        # Bundle im Beobachtungsmodus
npm run build      # Typprüfung (tsc) und optimiertes Bundle (esbuild)
npm test           # Gesamte Test-Suite (build + vitest)
npm run test:only  # Nur Tests (schneller beim Entwickeln)
npm run test:watch # Tests im interaktiven Watch-Modus
npm run deploy     # Automatisch Version bumpen, bauen und in den Obsidian-Vault kopieren
npm run deploy:only# Bauen und deployen ohne Versions-Bump
```

### Automatisches Versioning & Deployment
Mit `npm run deploy` wird das Skript `scripts/version-bump.mjs` aufgerufen. Es inkrementiert automatisch die Version (standardmäßig Patch; über Argumente auch `minor`, `major` oder explizite Versionen) synchron über drei Dateien:
1. `package.json`
2. `manifest.json`
3. `versions.json`

Danach wird das Production-Bundle gebaut und über `scripts/deploy.mjs` direkt in das Plugin-Verzeichnis des lokalen Obsidian-Vaults kopiert.

### GitHub Actions CI/CD Pipeline
Das Repository ist mit zwei automatisierten GitHub Actions Workflows ausgestattet:

- **CI Pipeline (`.github/workflows/ci.yml`):**
  - Wird bei jedem `push` auf `main` und bei jedem Pull Request ausgeführt.
  - Prüft Typen (`tsc`), baut das Bundle und führt alle 768 Tests mit Vitest aus.
- **Release Pipeline (`.github/workflows/release.yml`):**
  - Wird automatisch ausgelöst, sobald ein Tag (`v*`) gepusht wird, oder manuell per `workflow_dispatch`.
  - Erstellt ein offizielles GitHub Release und hängt `main.js`, `manifest.json` und `styles.css` an (kompatibel mit Obsidian BRAT und Community Plugins).

### Aufbau

```
src/
├── core/        reine Logik — kein Obsidian, hochgradig testbar
├── data/        die 66 Bücher
├── views/       Bibel-Ansicht, Studienbereich, Medienbereich
├── modals/      Quick-Insert, Buchraster, Medienauswahl, Rückfrage
├── indexers/    Vault-Index, Medien-Index
├── obsidian/    dünne Adapter für Vault-Zugriff
├── editor/      CodeMirror-Erweiterung für die Live-Vorschau
├── render/      Scripture-Karten
├── settings/    Einstellungs-Tab
└── ui/          Kontextmenü-Leiste
```

Eine Regel für `modals/`: **was von `Modal` erbt, liegt dort** — unabhängig
davon, welche Ansicht es öffnet. Vorher lagen vier Modale in drei Ordnern, weil
jedes dort entstanden war, wo es gebraucht wurde; jede Einzelentscheidung war
plausibel, zusammen ergaben sie keine Regel, und beim nächsten Modal hätte man
wieder geraten.

*Was* die drei Kontextmenüs anbieten, steht in `core/menus.ts` und nicht in der
Ansicht: die Reihenfolge der Einträge, welcher davon gefährlich ist, welcher
Text beim Kopieren herauskommt — das sind Entscheidungen. Möglich ist das, weil
ein Eintrag nichts tut, sondern einen Rückruf trägt, den der Aufrufer
mitbringt. Gebaut wird die Leiste weiterhin in `ui/Popover.ts`.

**Der Kern kennt Obsidian nicht.** Obsidians API lässt sich in Vitest nicht
laden, ohne den halben Editor zu mocken; Fachlogik, die direkt dagegen schreibt,
ist nicht mehr prüfbar. Faustregel: was etwas *entscheidet* (parsen, benennen,
umformen, eine URL bauen), gehört nach `core/` und bekommt einen Test; was nur
*bewegt* (Datei lesen, DOM anhängen), bleibt Adapter.

**Aber die Adapter werden trotzdem geprüft.** Zur Regel gehört eine
Kategorie, die anfangs übersehen wurde: *Zustandsentscheidungen*. „Ist dieses
Ergebnis noch aktuell?“, „läuft schon ein Aufbau?“, „in welche Datei gehört
diese Markierung?“ sind Entscheidungen, keine Bewegungen — und sie sassen alle
in `views/` und `indexers/`. `src/__tests__/support/obsidian-stub.ts` dampft
Obsidian auf ein paar Dutzend Zeilen ein; damit laufen `BibleReaderView`,
`StudyPane`, `VaultVerseIndexer` und `highlightWriter` unverändert im Test.
Die `*.concurrency.test.ts` prüfen genau das: dass ein spät zurückkommender
Lesevorgang kein neueres Ergebnis überschreibt, dass zwei Klicks kurz
hintereinander keine Markierung verlieren, dass zwei überlappende
Zeichenvorgänge nichts verdoppeln, dass eine umbenannte Notiz nicht doppelt
zählt, und dass eine Markierung nicht geschrieben wird, wenn der Vers seit dem
Zeichnen ein anderer ist.

`EditorState` und `EditorState.facet` brauchen kein DOM. Deshalb ist auch die
CodeMirror-Erweiterung prüfbar: `editor/livePreviewEmbeds.test.ts` sieht nach,
welche Bereiche ersetzt werden und ob die Dekoration als Block gilt.

Zwei Tests wachen darüber:

- `architecture.test.ts` schlägt fehl, sobald in `src/core/` oder `src/data/`
  ein `from "obsidian"` auftaucht. Reine Typimporte bleiben erlaubt — sie
  werden wegkompiliert.
- `bundle.test.ts` prüft das **gebaute** Artefakt: lädt als CommonJS, erbt von
  `Plugin`, bündelt Obsidian nicht ein, ist nicht älter als `src/`, und hält
  fest, welche Obsidian-Namen überhaupt benutzt werden — statisch aus dem
  Bundle *und* zur Laufzeit, weil keine der beiden Quellen allein genügt.
  Deshalb baut `npm test` vorher; `npm run test:only` lässt nur die Tests
  laufen. Ausserdem hängt er die Editor-Erweiterung des Bundles wirklich in
  einen `EditorState` — sie war einmal eine leere Attrappe, und genau die
  Erweiterung, die beim Einhängen eine Ausnahme warf, wurde dadurch nie
  eingehängt.

### Tests gegen den echten Vault

Vier Dateien prüfen nicht gegen erfundene Beispiele, sondern gegen die
Wirklichkeit. Ohne Vault überspringen sie sich; ein anderer Ort geht über
`VAULT_PATH=/pfad npm test`.

| Datei | Prüft |
| --- | --- |
| `vaultIntegrity.test.ts` | alle **1189 Kapitel** lösen auf und liefern Verse |
| `highlightVault.test.ts` | **93 180 Markieroperationen an 31 078 Versen** — jeder Vers der ganzen Bibel wird markiert, wieder befreit und muss zeichengenau zurückkommen. Läuft in unter einer Sekunde; es gibt keinen Grund, sich mit einer Stichprobe zu begnügen |
| `mentionScanner.vault.test.ts` | über **alle** Notizen des Vaults, nicht nur `Notes/`: jede Fundstelle löst auf ein gültiges Buch auf, zeigt auf ihren Text und liefert einen Auszug, in dem sie auch vorkommt |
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
