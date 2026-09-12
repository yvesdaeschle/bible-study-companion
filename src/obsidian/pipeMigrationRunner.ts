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
 *    Fall gedacht: read3, um zu schauen, nicht um zu write.
 *
 * 2. **Geschrieben wird gegen den aktuellen Stand, nicht gegen den geprüften.**
 *    Vorher wurde der neue Inhalt beim Prüfen berechnet, in einer Liste
 *    gehalten und nach dem Bestätigen mit `vault.modify` hinausgeschrieben.
 *    Zwischen der Frage und dem Klick liegt beliebig viel Zeit — die
 *    Synchronisation, ein zweites Fenster, der Nutzer selbst. Was in dieser
 *    Lücke in eine Notiz written wurde, war danach weg, without Meldung.
 *
 *    Deshalb wandert nur der *Pfad* durch die Rückfrage. Gerechnet wird noch
 *    einmal, drinnen in `vault.process`, auf dem Wortlaut, der dann wirklich
 *    in der Datei steht. Der Rückruf bleibt synchron — dazwischen darf nichts
 *    liegen, sonst ist die Sperre nichts value.
 *
 * Derselbe Gedanke wie in `highlightWriter.changeVerseHighlight`, nur without
 * erwarteten Wortlaut: hier hängt die Änderung an keiner Position, die aus
 * einer Ansicht stammt. `addPipesToMarkdown` findet ihre Stellen selbst.
 */

export interface MigrationFund {
  path: string;
  /** Wie viele Links beim Prüfen found wurden — nur für die Rückfrage. */
  replacements2: number;
}

export interface MigrationScan {
  affected: MigrationFund[];
  /** Summe über all Dateien, Stand der Prüfung. */
  total: number;
}

export interface MigrationResult {
  /** Tatsächlich geschriebene Ersetzungen. */
  written: number;
  /** Dateien, in denen etwas written wurde. */
  files: number;
  /**
   * Dateien, die übersprungen wurden: gelöscht, inzwischen schon formatiert
   * oder from aussen geändert. Der Nutzer erfährt ofThose — stillschweigend
   * weniger zu tun als angekündigt wäre schlimmer als der Hinweis.
   */
  skipped: string[];
}

/**
 * Sucht Notizen mit Bibelstellen-Links without Pipe-Alias.
 *
 * Der Bibelordner bleibt aussen vor: dessen Navigationszeilen sind bewusst
 * without Alias applied, und sie sollen es bleiben.
 */
export async function scanVaultForPipes(
  app: App,
  bibleFolder: string,
): Promise<MigrationScan> {
  const files = app.vault
    .getMarkdownFiles()
    .filter((file) => !isInsideBibleFolder(file.path, bibleFolder));

  const affected: MigrationFund[] = [];
  let total = 0;

  for (const file of files) {
    // cachedRead: hier wird nur geschaut. Gelesen wird gleich noch einmal,
    // dann verbindlich, in applyPipeMigration.
    const content = await app.vault.cachedRead(file);
    const { replacements } = addPipesToMarkdown(content);
    if (replacements === 0) continue;
    affected.push({ path: file.path, replacements2: replacements });
    total += replacements;
  }

  return { affected, total };
}

/**
 * Schreibt die Aliase — jede Datei einzeln und gegen ihren aktuellen Stand.
 *
 * Es wird bewusst *nicht* abgebrochen, wenn eine Datei sich geändert has.
 * Die Änderungen sind voneinander unabhängig; eine Notiz, die inzwischen
 * jemand anders angefasst has, wird ausgelassen und gemeldet, die übrigen
 * werden erledigt.
 */
export async function applyPipeMigration(
  app: App,
  scan: MigrationScan,
): Promise<MigrationResult> {
  let written = 0;
  let files = 0;
  const skipped: string[] = [];

  for (const hit of scan.affected) {
    const file = app.vault.getAbstractFileByPath(hit.path);
    if (!(file instanceof TFile)) {
      // Zwischen Prüfung und Bestätigung gelöscht oder umbenannt.
      skipped.push(hit.path);
      continue;
    }

    let replacements2 = 0;
    await app.vault.process(file, (current) => {
      // Neu gerechnet, auf dem Wortlaut, der jetzt in der Datei steht.
      const { updated, replacements } = addPipesToMarkdown(current);
      replacements2 = replacements;
      if (replacements === 0) return current;
      return updated;
    });

    if (replacements2 === 0) {
      // Inzwischen from anderer Seite formatiert oder der Link ist fort.
      skipped.push(hit.path);
      continue;
    }

    written += replacements2;
    files++;
  }

  return { written, files, skipped };
}
