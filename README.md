<div align="center">

<img src="assets/brand/bible-study-companion-icon.svg" width="84" height="84" alt="Bible Study Companion Icon">

# Bible Study Companion für Obsidian

**Ablenkungsfreier Bibelleser für lokale Markdown-Kapitel — mit Versnavigation, Erwähnungen im Vault, Medienanhängen und Scripture-Karten.**

<p>
  <a href="https://github.com/yvesdaeschle/bible-study-companion/releases/latest"><img src="https://img.shields.io/github/v/release/yvesdaeschle/bible-study-companion?label=Release&color=F4CE63&labelColor=24211D&style=flat" alt="Aktuelles Release"></a>
  <a href="https://github.com/yvesdaeschle/bible-study-companion/actions/workflows/verify.yml"><img src="https://img.shields.io/github/actions/workflow/status/yvesdaeschle/bible-study-companion/verify.yml?branch=main&label=Verify&labelColor=24211D&logo=githubactions&logoColor=white&style=flat" alt="Verify Status"></a>
  <a href="manifest.json"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fyvesdaeschle%2Fbible-study-companion%2Fmain%2Fmanifest.json&query=%24.minAppVersion&prefix=%E2%89%A5%20&label=Obsidian&color=7C3AED&labelColor=24211D&logo=obsidian&logoColor=white&style=flat" alt="Mindestversion von Obsidian"></a>
  <img src="https://img.shields.io/badge/Plattform-Desktop%20%26%20Mobil-24533B?labelColor=24211D&style=flat" alt="Desktop und Mobil">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/yvesdaeschle/bible-study-companion?label=Lizenz&color=193D68&labelColor=24211D&logo=opensourceinitiative&logoColor=white&style=flat" alt="MIT-Lizenz"></a>
</p>

<p>
  <a href="#vorschau">Vorschau</a> ·
  <a href="#highlights">Highlights</a> ·
  <a href="#schnellstart">Schnellstart</a> ·
  <a href="#funktionen">Funktionen</a> ·
  <a href="#tastenkürzel">Kürzel</a> ·
  <a href="#befehle">Befehle</a> ·
  <a href="#einstellungen">Einstellungen</a> ·
  <a href="#installation-und-entwicklung">Entwicklung</a>
</p>

</div>

---

## Vorschau

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/hero-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="assets/screenshots/hero-light.png">
  <img src="assets/screenshots/hero-light.png" width="100%" alt="Bible Study Companion auf Desktop und iPhone mit Psalm 23">
</picture>

<p align="center">
  <sub>Beispieltexte aus der gemeinfreien <em>Elberfelder Bibel 1905</em> (via <a href="https://eBible.org/deuelo/">eBible.org</a>) · Beispielnotiz: <a href="examples/demo-notiz.md"><code>demo-notiz.md</code></a> · Einzelansichten: <a href="assets/screenshots/hero-light.png">Hell</a> · <a href="assets/screenshots/hero-dark.png">Dunkel</a></sub>
</p>

Das Plugin **liest** deine Kapiteldateien ausschließlich und schreibt nie hinein.

### Buchraster, Omnibox & Tastenkürzel

![Buch- und Kapitelraster neben Omnibox-Direktsprung und Tastenkürzeln](assets/screenshots/picker-menu-showcase.png)

### Bibelstellen in Notiz & Scripture-Karten

![Seitenleiste Bibelstellen in Notiz neben eingebetteten Scripture-Karten](assets/screenshots/sidebar-cards-showcase.png)

### Schnelleinfügen & mobile Zwei-Reiter-Ansicht

![Schnelleinfügen-Dialog über einer Notiz neben der mobilen Ansicht auf dem iPhone](assets/screenshots/mobile-quickinsert-showcase.png)

---

## Highlights

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Ablenkungsfreier Bibelleser</strong><br>
      Schlichter Kapiteltext mit fließender Versnavigation, Buch- und Kapitelraster für alle 66 Bücher, fehlertoleranter Omnibox (<code>/</code>), Verlaufsliste und Psalmen-Überschriften.
    </td>
    <td width="50%" valign="top">
      <strong>Erwähnungen im Vault</strong><br>
      Zeigt im Bereich <strong>Persönliches Studium</strong> jede Notiz, die einen Vers nennt — als Wiki-Link, im Fließtext (inkl. Ketten und Kapitelwechsel) oder in Frontmatter-Eigenschaften.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Medien zum Vers</strong><br>
      Bilder, Audio und PDFs direkt an einen Vers hängen, ziehen und ablegen — verwaltet in einer eigenen Index-Datei außerhalb des Bibelordners, ohne leere Notizen zu erzeugen.
    </td>
    <td width="50%" valign="top">
      <strong>Bibelstellen in Notiz</strong><br>
      Eigene Seitenleiste mit allen Stellen der aktiven Notiz, gruppiert nach H2/H3-Überschriften, inklusive Verstext und direktem Zugriff auf das Studium.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Scripture-Karten &amp; Schnelleinfügen</strong><br>
      <code>![[Psalm 23#1-3]]</code> wird in Leseansicht und Live-Vorschau zur ruhigen Karte — ohne Fremdlinks oder Badges. Per Dialog schnell Link, Zitat oder Einbettung setzen.
    </td>
    <td width="50%" valign="top">
      <strong>Desktop, iPad &amp; iPhone</strong><br>
      Unter 650 px wechseln die zwei Spalten automatisch auf die Reiter <strong>Text</strong> und <strong>Studium</strong> (bzw. <strong>Vers …</strong>). Auf dem iPhone spart der <strong>Schlanke Modus</strong> standardmäßig Akku und Ladezeit.
    </td>
  </tr>
</table>

---

## Schnellstart

> [!IMPORTANT]
> Fertige Dateien findest du unter **[GitHub Releases](https://github.com/yvesdaeschle/bible-study-companion/releases/latest)** — als ZIP-Paket oder einzeln. Das Plugin bringt selbst keine Bibeltexte mit — es liest lokale Markdown-Dateien aus deinem Vault.

1. **Bibeltext bereitstellen:** Lege Kapiteldateien einer Übersetzung deiner Wahl (z. B. gemeinfrei: *Elberfelder Bibel 1905*, *Menge 1939* oder *Luther 1912*) in deinen Vault — standardmäßig nach `_System/Bibel`.
2. **Plugin installieren:** Entpacke das ZIP aus dem neuesten Release direkt in `.obsidian/plugins/` — oder kopiere `manifest.json`, `main.js` und `styles.css` einzeln in `.obsidian/plugins/bible-study-companion/`. Eine bestehende `data.json` bleibt beim Aktualisieren erhalten.
3. **Aktivieren & öffnen:** Schalte **Bible Study Companion** unter **Einstellungen → Community-Plugins** ein und starte über das Buchsymbol oder **Bibel öffnen** (`⌘P` / `Ctrl+P`).

```text
_System/Bibel/01 1. Mose/1. Mose 1.md       ← ###### 1 + Verstext
_System/Medien/medien-index.md              ← Medien je Vers
```

<details>
<summary><strong>Erwartetes Kapitelformat anzeigen</strong></summary>

Pro Buch ein nummerierter Ordner (`01 1. Mose/`, `19 Psalmen/` …), pro Kapitel eine Datei (`Psalm 23.md`). Einkapitel-Bücher (`Obadja.md`, `Judas.md`) heißen wie das Buch.

```markdown
# Psalm 23

[[Psalm 22|← Psalm 22]] | [[Psalmen]] | [[Psalm 24|Psalm 24 →]]
***

###### -
*Ein Psalm von David.*

###### 1
Jehova ist mein Hirte, mir wird nichts mangeln.

###### 2
Er lagert mich auf grünen Auen, er führt mich zu stillen Wassern.
```

Die vollständige Formatbeschreibung steht in [docs/BIBLE_FORMAT.md](docs/BIBLE_FORMAT.md). macOS legt Umlaute teilweise zerlegt (NFD) ab — das Plugin sucht jeden Pfad automatisch in NFC und NFD.

</details>

---

## Funktionen

### Bibel (Leser)

Öffnen über das Buchsymbol in der Seitenleiste oder **Bibel öffnen**. `‹ ›` blättern über Buchgrenzen, auf dem Telefon auch per Wischgeste. Der Kapiteltitel öffnet das **Buch- und Kapitelraster**, die **Omnibox** (`/`) springt fehlertolerant an jede Stelle (`1Mo 49:14`, `ps 23`, `offenb 21:3`; Umlaute, Punkte und Groß-/Kleinschreibung spielen keine Rolle). „Zurück“ kennt den Verlauf der letzten Stellen.

**Versmenü.** Ein Klick auf die Versnummer öffnet die kompakte Leiste: **Mit Quellenangabe kopieren** sowie unter **Mehr** **Datei oder Bild anhängen** und **Link kopieren**. Markierst du Text — auch über mehrere Verse — erscheint ebenfalls **Mit Quellenangabe kopieren**. Ein Marker am linken Rand zeigt, wie viele Notizen den Vers im Vault erwähnen.

### Persönliches Studium

Direkt neben dem Bibeltext (in der Breite ziehbar, unter 650 px als eigener Reiter **Studium** bzw. **Vers …**) liegen zwei einklappbare Abschnitte:

- **Erwähnungen im Vault:** Findet Wiki-Links, Fließtext-Stellen (`1Mo 49:14`, `Joh. 3:16`, Ketten mit `;`, auch über Kapitelgrenzen) und konfigurierte Frontmatter-Eigenschaften. Codeblöcke, Inline-Code und reguläres Frontmatter bleiben ausgenommen; mehrdeutige Kurzformen (`Mi`, `Ob`, `Job`) zählen nur mit Doppelpunkt. Umfangreiche Archivordner lassen sich über die Einstellungen ausnehmen.
- **Medien zum Vers:** Bilder, Audio und PDFs per Dateiwahl, Drag-and-Drop oder aus dem Versmenü anhängen. Verwaltet in einer separaten Markdown-Datei (`_System/Medien/medien-index.md`), geschrieben ausschließlich nach vorheriger Prüfung des Frontmatters.

### Bibelstellen in Notiz

Die Seitenleiste (**Bibelstellen in Notiz anzeigen**) bündelt alle Stellen der aktiven Notiz, gruppiert nach H2/H3-Überschriften, mit Verstext und dem **Persönlichen Studium** direkt darunter.

### Scripture-Karten

In der Leseansicht und Live-Vorschau kannst du eine Bibelstelle direkt als Callout schreiben. Alle drei Varianten zeigen die Verse 5 und 6 aus der lokalen Kapitelnotiz für Hesekiel 9.

```markdown
> [!bibel] Hes 9:5-6

> [!b] Hes 9:5-6

> [!bibel]
> Hes 9:5-6
```

Für eine grüne Lesekarte schreibst du `> [!lesen] Hes 9:5-6` oder `> [!bibel] Lies Hes 9:5-6`. Tippe auf den Titel, um die Stelle im Bibelleser zu öffnen. Die Stelle steht entweder allein im Titel oder als einziger Text unter dem Standardtitel. Eigene Versinhalte und vorhandene Einbettungen bleiben erhalten. Die Kurzform fügt der Markdown-Datei keinen Link hinzu. Im Vortrag übernimmt Stage Mode die Darstellung.

`![[Psalm 23#1-3]]` oder `![[1Mo 49:33-50:2]]` wird in Leseansicht und Live-Vorschau als ruhige Karte mit Verstext dargestellt. Ein Klick auf den Titel öffnet die Stelle im Leser. Einbettungen ohne Vers, Notizen, Bilder und Code bleiben unberührt.

### Bibelstelle suchen / einfügen

Über **Bibelstelle suchen / einfügen** suchst du von überall im Vault nach einer Stelle (kein Standardkürzel vorbelegt): Link (`↵`), Zitat (`⇧↵`), Einbettung (`⌘↵`) oder im Leser öffnen (`⌘G`).

---

## Tastenkürzel

Im Leser stehen folgende Kürzel direkt zur Verfügung (`?` öffnet die Übersicht im Plugin):

| Taste | Aktion |
| --- | --- |
| <kbd>j</kbd> / <kbd>k</kbd> oder <kbd>↓</kbd> / <kbd>↑</kbd> | Nächster / vorheriger Vers |
| <kbd>←</kbd> / <kbd>→</kbd> | Vorheriges / nächstes Kapitel |
| <kbd>/</kbd> | Omnibox („Springen“) fokussieren |
| <kbd>c</kbd> | Aktiven Vers mit Quellenangabe kopieren |
| <kbd>v</kbd> | Versmenü für den aktiven Vers öffnen |
| <kbd>Esc</kbd> | Aktiven Vers aufheben oder Omnibox schließen |
| <kbd>?</kbd> | Alle Tastenkürzel anzeigen |

---

## Befehle

| Befehl | Wirkung |
| --- | --- |
| **Bibel öffnen** | Öffnet den Leser |
| **Persönliches Studium öffnen** | Zeigt das Studienpanel neben dem Text (schmal: im Reiter) |
| **Bibelstellen in Notiz anzeigen** | Öffnet die Seitenleiste zur aktiven Notiz |
| **Bibelstelle suchen / einfügen** | Link, Zitat oder Einbettung an der Cursorposition |
| **Markierte Bibelstelle in der Bibel öffnen** | Öffnet die markierte Stelle (aktiv bei gültiger Auswahl) |
| **Bibelstellen in Wiki-Links umwandeln (aktive Notiz)** | `1Mo 49:14` → `[[1. Mose 49#14\|1Mo 49:14]]` |
| **Bibelstellen in Wiki-Links umwandeln (ganzer Vault)** | Dasselbe für alle Notizen außerhalb des Bibelordners und ausgenommener Ordner |
| **Bibelstellen-Links mit Kurznamen versehen (aktive Notiz)** | Ergänzt Kurznamen-Aliase an bestehenden Bibel-Links |
| **Bibelstellen-Links mit Kurznamen versehen (ganzer Vault)** | Dasselbe für den gesamten Vault |

Massen-Umwandlungen zeigen vorab Anzahl und Beispiele und bitten um Bestätigung; Uhrzeiten, bestehende Links, Codeblöcke und Überschriften bleiben unberührt.

---

## Einstellungen

| Option | Vorgabe | Zweck |
| --- | --- | --- |
| **Ordner der Bibel** | `_System/Bibel` | Ordner mit den Buchordnern (zeigt „gefunden“ / „nicht da“) |
| **Medien-Index** | `_System/Medien/medien-index.md` | Bewusst außerhalb des Bibelordners, damit Anhänge beim Texttausch erhalten bleiben |
| **Wo die Bibel aufgeht** | `Automatisch` | Desktop: rechte Seitenleiste · iPad/iPhone: Hauptbereich |
| **Schlanker Modus** | `Automatisch am iPhone` | Deaktiviert Vault-Indexierung und eigene Bibel-/Studienansichten; Scripture-Karten, Schnelleinfügen und Links bleiben aktiv |
| **Ordner ausnehmen** | *(leer)* | Schließt große Archive von der Erwähnungssuche aus |
| **Frontmatter-Eigenschaften** | *(leer)* | Eigenschaften, deren Bibelstellen als Erwähnungen zählen |

Ungültige Werte fallen sicher auf ihre Vorgabe zurück; eine beschädigte `data.json` wird als `data.beschaedigt-<Datum>.json` im Plugin-Ordner gesichert.

**Plugin entfernen:** Ausschalten und deinstallieren. Bibeltext und Medien-Index bleiben unberührt. Nur Links auf einen Versbereich (`[[Johannes 3#16-17]]`) führen ohne Plugin ins Kapitel statt zum Bereich.

---

## Installation und Entwicklung

<p>
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A5%2022-339933?labelColor=24211D&logo=nodedotjs&logoColor=white&style=flat" alt="Node.js 22 oder neuer">
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?labelColor=24211D&logo=typescript&logoColor=white&style=flat" alt="TypeScript">
  <img src="https://img.shields.io/badge/Vitest-5-6E9F18?labelColor=24211D&logo=vitest&logoColor=white&style=flat" alt="Vitest">
</p>

Voraussetzung: Node.js ≥ 22 und npm.

```bash
npm ci
npm run einrichten -- --vault ~/Pfad/zum/Vault
```

Alternativ kannst du auf macOS `einrichten.command` doppelklicken. Das Ziel wird lokal in `deploy.local.json` (von git ignoriert; Vorlage: `deploy.example.json`) gespeichert.

| Befehl | Wirkung |
| --- | --- |
| `npm run dev` | Beobachtungsmodus: baut und lädt Änderungen direkt in Obsidian nach |
| `npm run build` | Typprüfung (`src/` und `tests/`) und optimiertes Bundle in `dist/` |
| `npm run test` | Build + alle Unit- und Adapter-Tests (Vitest) |
| `npm run test:only` | Nur Tests ohne erneuten Build |
| `npm run test:perf` | Performance-Tests für Suche und Umwandlung |
| `npm run verify` | Tests + Build + Release-ZIP (`releases/bible-study-companion-<version>.zip`) |
| `npm run bump -- patch` | Erhöht die Version ausschließlich in `manifest.json` (`patch`, `minor`, `major` oder `x.y.z`) |
| `npm run deploy` | Baut, legt ein Backup an, installiert atomar und lädt das Plugin in Obsidian neu |
| `npm run rollback` | Stellt die letzte lokale Backup-Version im Vault wieder her |
| `npm run check:obsidian-min` | Prüft Kompatibilität gegen `minAppVersion` aus `manifest.json` |

<details>
<summary><strong>Architektur, Tests & Fehlerbehebung</strong></summary>

**Aufbau.** `src/core/` enthält reine Logik ohne Obsidian-Abhängigkeiten (`architecture.test.ts` erzwingt diese Trennung). `src/views/`, `src/indexers/`, `src/obsidian/`, `src/editor/` und `src/modals/` sind dünne Adapter. `src/styles/` wird beim Build zu `dist/styles.css` zusammengefügt. Bücher und Abkürzungen liegen zentral in `src/data/bibleBooks.ts`.

**Tests mit synthetischem Vault.** Standardmäßig erzeugt ein Testhelfer einen vollständigen Vault aus erfundenen Texten (66 Bücher, 1189 Kapitel, Umlaute, zerlegtes Unicode, Psalmen-Überschriften). Mit `VAULT_PATH=/pfad/zum/vault npm run test:only` lässt sich zusätzlich ein eigener Vault schreibgeschützt prüfen (`npm run test:vault`).

**Typische Probleme:**
- **„… wurde nicht gefunden“ statt Bibeltext:** Einstellungen → „Ordner der Bibel“ auf den Ordner mit den Buchordnern (`01 1. Mose`, …) setzen.
- **Deploy trifft nicht den gewünschten Vault:** Einmal `npm run einrichten -- --vault <Pfad>` ausführen oder `deploy.local.json` (Vorlage: `deploy.example.json`) anlegen.
- **Neue Version wirkt nicht:** Plugin aus- und wieder einschalten (iPad: Sync abwarten und Obsidian komplett neu starten).
- **Eine Stelle zählt nicht bei Erwähnungen:** Sie steht in Code, im regulären Frontmatter oder in einem ausgenommenen Ordner.

Wartungshinweise (Obsidian-Updates, neues Gerät): [docs/WARTUNG.md](docs/WARTUNG.md).

</details>

---

## Lizenz

Der Quellcode von **Bible Study Companion** steht unter der [MIT-Lizenz](LICENSE).

Die MIT-Lizenz gilt ausschließlich für den Plugin-Code, nicht für Bibeltexte, die du selbst in deinem Vault verwendest. Die in den Screenshots und in [examples/demo-notiz.md](examples/demo-notiz.md) gezeigten Bibelverse stammen aus der gemeinfreien *Elberfelder Bibel 1905* (Übersetzung: Julius Anton von Poseck, Carl Brockhaus und John Nelson Darby; Quelle: [eBible.org](https://eBible.org/deuelo/), Public Domain).
