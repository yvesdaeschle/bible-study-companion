import { App, TFile } from "obsidian";
import { addPipesToMarkdown } from "../core/pipeMigration";
import { isInsideBibleFolder } from "../core/pathResolver";

/**
 * Der Vault-weite Durchlauf für „Bibelstellen mit Pipe-Aliasen versehen“.
 *
 * Zwei Dinge unterscheiden ihn von der Fassung, die vorher in main.ts stand,
 * und beide sind der Grund, dass es diese Datei gibt.
 *
 * 1. **Geprüft wird aus dem Zwischenspeicher, nicht von der Platte.** Vorher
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
 *    Lücke in eine Notiz geschrieben wurde, war danach weg, ohne Meldung.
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
  pfad: string;
  /** Wie viele Links beim Prüfen gefunden wurden — nur für die Rückfrage. */
  ersetzungen: number;
}

export interface MigrationScan {
  betroffen: MigrationFund[];
  /** Summe über alle Dateien, Stand der Prüfung. */
  gesamt: number;
}

export interface MigrationResult {
  /** Tatsächlich geschriebene Ersetzungen. */
  geschrieben: number;
  /** Dateien, in denen etwas geschrieben wurde. */
  dateien: number;
  /**
   * Dateien, die übersprungen wurden: gelöscht, inzwischen schon formatiert
   * oder von aussen geändert. Der Nutzer erfährt davon — stillschweigend
   * weniger zu tun als angekündigt wäre schlimmer als der Hinweis.
   */
  uebersprungen: string[];
}

/**
 * Sucht Notizen mit Bibelstellen-Links ohne Pipe-Alias.
 *
 * Der Bibelordner bleibt aussen vor: dessen Navigationszeilen sind bewusst
 * ohne Alias gesetzt, und sie sollen es bleiben.
 */
export async function scanVaultForPipes(
  app: App,
  bibleFolder: string,
): Promise<MigrationScan> {
  const dateien = app.vault
    .getMarkdownFiles()
    .filter((datei) => !isInsideBibleFolder(datei.path, bibleFolder));

  const betroffen: MigrationFund[] = [];
  let gesamt = 0;

  for (const datei of dateien) {
    // cachedRead: hier wird nur geschaut. Gelesen wird gleich noch einmal,
    // dann verbindlich, in applyPipeMigration.
    const inhalt = await app.vault.cachedRead(datei);
    const { replacements } = addPipesToMarkdown(inhalt);
    if (replacements === 0) continue;
    betroffen.push({ pfad: datei.path, ersetzungen: replacements });
    gesamt += replacements;
  }

  return { betroffen, gesamt };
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
  let geschrieben = 0;
  let dateien = 0;
  const uebersprungen: string[] = [];

  for (const fund of scan.betroffen) {
    const datei = app.vault.getAbstractFileByPath(fund.pfad);
    if (!(datei instanceof TFile)) {
      // Zwischen Prüfung und Bestätigung gelöscht oder umbenannt.
      uebersprungen.push(fund.pfad);
      continue;
    }

    let ersetzungen = 0;
    await app.vault.process(datei, (aktuell) => {
      // Neu gerechnet, auf dem Wortlaut, der jetzt in der Datei steht.
      const { updated, replacements } = addPipesToMarkdown(aktuell);
      ersetzungen = replacements;
      if (replacements === 0) return aktuell;
      return updated;
    });

    if (ersetzungen === 0) {
      // Inzwischen von anderer Seite formatiert oder der Link ist fort.
      uebersprungen.push(fund.pfad);
      continue;
    }

    geschrieben += ersetzungen;
    dateien++;
  }

  return { geschrieben, dateien, uebersprungen };
}
