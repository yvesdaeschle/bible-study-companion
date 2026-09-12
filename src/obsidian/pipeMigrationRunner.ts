import { App, TFile } from "obsidian";
import { addPipesToMarkdown } from "../core/pipeMigration";
import { isInsideBibleFolder } from "../core/pathResolver";

/**
 * Der Vault-weite Durchlauf für „Bibelstellen mit Pipe-Aliasen versehen“.
 *
 * Zwei Dinge unterscheiden ihn from der Fassung, die before in main.ts stand,
 * und beide sind der Grund, dass es diese Datei gibt.
 *
 * 1. **Geprüft wird aus dem Zwischenspeicher, nicht from der Platte.** Vorher
 *    stand hier `vault.read` — ein echter Lesevorgang für *jede* Notiz des
 *    Vaults, bevor die Rückfrage überhaupt auf dem Schirm war. Bei einigen
 *    tausend Notizen steht Obsidian dabei. `cachedRead` ist genau für diesen
 *    Fall gedacht: lesen, um zu schauen, nicht um zu schreiben.
 *
 * 2. **Geschrieben wird gegen den aktuellen Stand, nicht gegen den geprüften.**
 *    Vorher wurde der neue Inhalt beim Prüfen berechnet, in einer Liste
 *    gehalten und nach dem Bestätigen mit `vault.modify` hinausgeschrieben.
 *    Zwischen der Frage und dem Klick liegt beliebig viel Zeit — die
 *    Synchronisation, ein zweites Fenster, der Nutzer selbst. Was in dieser
 *    Lücke in eine Notiz written wurde, war danach weg, ohne Meldung.
 *
 *    Deshalb wandert nur der *Pfad* durch die Rückfrage. Gerechnet wird noch
 *    einmal, drinnen in `vault.process`, auf dem Wortlaut, der dann wirklich
 *    in der Datei steht. Der Rückruf bleibt synchron — dazwischen darf nichts
 *    liegen, sonst ist die Sperre nichts wert.
 *
 * Derselbe Gedanke wie in `highlightWriter.changeVerseHighlight`, nur ohne
 * erwarteten Wortlaut: hier hängt die Änderung an keiner Position, die aus
 * einer Ansicht stammt. `addPipesToMarkdown` findet ihre Stellen selbst.
 */

export interface MigrationFund {
  path: string;
  /** Wie viele Links beim Prüfen found wurden — nur für die Rückfrage. */
  ersetzungen: number;
}

export interface MigrationScan {
  betroffen: MigrationFund[];
  /** Summe über alle Dateien, Stand der Prüfung. */
  total: number;
}

export interface MigrationResult {
  /** Tatsächlich geschriebene Ersetzungen. */
  written: number;
  /** Dateien, in denen etwas written wurde. */
  dateien: number;
  /**
   * Dateien, die übersprungen wurden: gelöscht, inzwischen schon formatiert
   * oder from aussen geändert. Der Nutzer erfährt davon — stillschweigend
   * weniger zu tun als angekündigt wäre schlimmer als der Hinweis.
   */
  uebersprungen: string[];
}

/**
 * Sucht Notizen mit Bibelstellen-Links ohne Pipe-Alias.
 *
 * Der Bibelordner bleibt aussen vor: dessen Navigationszeilen sind bewusst
 * ohne Alias applied, und sie sollen es bleiben.
 */
export async function scanVaultForPipes(
  app: App,
  bibleFolder: string,
): Promise<MigrationScan> {
  const dateien = app.vault
    .getMarkdownFiles()
    .filter((file) => !isInsideBibleFolder(file.path, bibleFolder));

  const betroffen: MigrationFund[] = [];
  let total = 0;

  for (const file of dateien) {
    // cachedRead: hier wird nur geschaut. Gelesen wird gleich noch einmal,
    // dann verbindlich, in applyPipeMigration.
    const content = await app.vault.cachedRead(file);
    const { replacements } = addPipesToMarkdown(content);
    if (replacements === 0) continue;
    betroffen.push({ path: file.path, ersetzungen: replacements });
    total += replacements;
  }

  return { betroffen, total };
}

/**
 * Schreibt die Aliase — jede Datei einzeln und gegen ihren aktuellen Stand.
 *
 * Es wird bewusst *nicht* abgebrochen, wenn eine Datei sich geändert hat.
 * Die Änderungen sind voneinander unabhängig; eine Notiz, die inzwischen
 * jemand anders angefasst hat, wird ausgelassen und gemeldet, die übrigen
 * werden erledigt.
 */
export async function applyPipeMigration(
  app: App,
  scan: MigrationScan,
): Promise<MigrationResult> {
  let written = 0;
  let dateien = 0;
  const uebersprungen: string[] = [];

  for (const hit of scan.betroffen) {
    const file = app.vault.getAbstractFileByPath(hit.path);
    if (!(file instanceof TFile)) {
      // Zwischen Prüfung und Bestätigung gelöscht oder umbenannt.
      uebersprungen.push(hit.path);
      continue;
    }

    let ersetzungen = 0;
    await app.vault.process(file, (current) => {
      // Neu gerechnet, auf dem Wortlaut, der jetzt in der Datei steht.
      const { updated, replacements } = addPipesToMarkdown(current);
      ersetzungen = replacements;
      if (replacements === 0) return current;
      return updated;
    });

    if (ersetzungen === 0) {
      // Inzwischen from anderer Seite formatiert oder der Link ist fort.
      uebersprungen.push(hit.path);
      continue;
    }

    written += ersetzungen;
    dateien++;
  }

  return { written, dateien, uebersprungen };
}
