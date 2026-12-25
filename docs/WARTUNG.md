# Wartung: was zu tun ist, wenn sich etwas ändert

Für die Fälle, die von Zeit zu Zeit kommen. Schritte mit **⌨ Terminal** laufen im Terminal am
Mac, im Ordner dieses Projekts. Alles andere geschieht in Obsidian.

Was nie ins Repository kommt: eigene Bibeldateien und alles im Ordner `files/` (steht in
`.gitignore`).

---

## Ein neuer Bibeltext

Die Kapiteldateien im Bibelordner werden außerhalb des Plugins erstellt; das Plugin liest
sie nur und schreibt nie hinein. Ihr Format steht in [BIBLE_FORMAT.md](BIBLE_FORMAT.md).
Gibt es eine neue Ausgabe oder möchtest du eine andere Übersetzung verwenden, nur die
Kapiteldateien ersetzen und alles andere liegen lassen.

> **Den Bibelordner nie unbesehen löschen.** In älteren Einrichtungen lagen dort der
> Medien-Index (`medien-index.md`) und angehängte Bilder oder PDFs. Der Medien-Index gehört
> nach `_System/Medien/medien-index.md` (einstellbar unter Einstellungen → „Erweitert“).

---

## Ein Obsidian-Update

Das Plugin braucht Obsidian ab 1.7.2 (steht in `manifest.json`). Nach einem größeren
Obsidian-Update einmal kurz prüfen:

1. ⌘P → „Bibel öffnen“, ein Kapitel (z. B. Johannes 3). Text, Versnummern, Studienbereich
   rechts?
2. Eine Versnummer anklicken: das Menü erscheint?
3. Eine Notiz mit `![[Johannes 3#16]]` öffnen: die Karte zeigt den Vers?

Geht etwas davon nicht: **⌨ Terminal** `npm test` (alle Tests) und mit gesetztem
`VAULT_PATH` zusätzlich `VAULT_PATH=/pfad/zum/testvault npm run test:vault` (liest den
Vault nur, schreibt nichts). Rote Tests zeigen meist, welche Obsidian-Schnittstelle sich
geändert hat. Die Einstiegspunkte stehen in `src/main.ts`.

Ändert Obsidian seine Mindestversion für Plugins oder fällt eine Schnittstelle weg, die
Mindestversion in `manifest.json` anheben. Ob der Code mit der
versprochenen Mindestversion auskommt, prüft **⌨ Terminal** `npm run check:obsidian-min`:
es kompiliert gegen die Typdefinitionen genau dieser Obsidian-Version und nennt jede
Schnittstelle, die es dort noch nicht gibt (beim ersten Lauf mit Netz).

**Prüfstellen, die zuerst brechen** (interne Obsidian-Schnittstellen, kein Teil der
offiziellen API):

- `workspace.on("hover-link")` in `src/main.ts`: die Seitenvorschau beim Überfahren einer
  Bibelstelle. Geht sie nicht mehr, ist dieser Event weg oder umbenannt.
- `app.setting.open()` / `openTabById()` in `src/views/readerMissing.ts`: der Knopf
  „Einstellungen öffnen“, wenn der Bibelordner fehlt.

Nach einem großen Obsidian-Update von Hand prüfen (siehe oben); dieses Projekt startet
Obsidian weder in Tests noch im Release.

---

## Ein neues Gerät

**Neuer Mac:**

1. Obsidian installieren, den Vault über den Sync holen und einmal öffnen.
2. **⌨ Terminal:** [Homebrew](https://brew.sh) installieren, dann

   ```bash
   brew install node git
   ```

3. Das Projekt an einen festen Ort holen (`git clone …`), etwa
   `~/Documents/dev/bible-study-companion`.
4. Im Projektordner **`einrichten.command` doppelklicken**, den Vault-Ordner ins Fenster
   ziehen, Eingabetaste. Es merkt den Vault für `npm run deploy`, prüft, ob der Vault
   den Bibeltext hat, und kopiert das Plugin in den Vault.
5. In Obsidian das Plugin aus- und einschalten.
6. Einmal ⌘P → „Bibel öffnen“: steht das Kapitel da?

**Neues iPad oder iPhone:**

1. Obsidian installieren, den Vault über den Sync holen. `.obsidian/plugins` muss
   mitsynchronisiert werden (bei Obsidian Sync: „Installierte Community-Plugins“ und
   „Einstellungen für Plugins“ einschalten).
2. Community-Plugins erlauben, *Bible Study Companion* einschalten.
3. Einstellungen → „Wo die Bibel aufgeht“: „Automatisch“ öffnet sie im Hauptbereich.

---

## Eine neue Version des Plugins ausliefern

**⌨ Terminal:**

```bash
npm run bump -- patch
npm run verify
npm run deploy
```

`bump` erhöht die Version ausschließlich in `manifest.json` (`package.json` und
`package-lock.json` bleiben auf `0.0.0`). `deploy` baut, legt ein Backup an, installiert
atomar in den Vault (Default `Notes` oder `deploy.local.json`) und lädt das Plugin in
Obsidian neu. Ein Push auf `main` veröffentlicht neue Manifest-Versionen automatisch als
GitHub-Release inkl. ZIP und behält nur die zwei neuesten Releases.
