import {
  App,
  Notice,
  TFile,
  TFolder,
  normalizePath as obsidianNormalizePath,
  parseYaml,
} from "obsidian";
import type { BibleBook } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import {
  parseMediaIndex,
  hasMediaEntry,
  addMediaEntry,
  emptyMediaIndex,
  frontmatterOf,
  mediaKind,
  fallbackTitle,
  type MediaEntry,
  type MediaKind,
} from "../core/mediaIndex";
import { parseReference, formatRef } from "../core/referenceParser";
import { verseKey } from "../core/mentionScanner";

/**
 * Pflegt Resources/Bibel/Medien/medien-index.md.
 *
 * Die Zuordnung im Index steht als Text ("1Mo 49:14"). Beim Lesen wird jeder
 * Schlüssel durch den Referenz-Parser geschickt, damit auch "1. Mose 49:14"
 * oder "1. Mose 49,14" treffen — von Hand ergänzte Einträge sollen nicht
 * daran scheitern, dass sie anders geschrieben sind als unsere eigenen.
 */

export interface MediaHit extends MediaEntry {
  kind: MediaKind;
  /** Aufgelöste Datei im Vault, falls vorhanden. */
  file: string;
  resolved: TFile | null;
  /** Woher der Eintrag stammt. */
  source: "index" | "note";
}

export class MediaIndexManager {
  /** Versschlüssel in kanonischer Form → Einträge. */
  private index = new Map<string, MediaEntry[]>();

  constructor(
    private readonly app: App,
    private readonly einstellungen: () => BibleStudySettings,
  ) {}

  /** Liest die Indexdatei neu ein. */
  async reload(): Promise<void> {
    this.index.clear();
    const datei = this.indexDatei();
    if (!datei) return;

    const roh = parseMediaIndex(await this.app.vault.cachedRead(datei));
    for (const [schluessel, eintraege] of roh) {
      const kanonisch = this.kanonisiere(schluessel);
      if (!kanonisch) continue;
      this.index.set(kanonisch, [...(this.index.get(kanonisch) ?? []), ...eintraege]);
    }
  }

  /** Ist diese Datei der Medien-Index? */
  istIndexDatei(pfad: string): boolean {
    return obsidianNormalizePath(pfad) === obsidianNormalizePath(this.einstellungen().mediaIndexPath);
  }

  private indexDatei(): TFile | null {
    const pfad = obsidianNormalizePath(this.einstellungen().mediaIndexPath);
    const datei = this.app.vault.getAbstractFileByPath(pfad);
    return datei instanceof TFile ? datei : null;
  }

  /** Wandelt einen beliebig geschriebenen Schlüssel in die kanonische Form. */
  private kanonisiere(schluessel: string): string | null {
    const stelle = parseReference(schluessel);
    if (!stelle || stelle.startVerse === null) return null;
    return verseKey(stelle.book, stelle.chapter, stelle.startVerse);
  }

  /** Medien eines Verses aus der Indexdatei. */
  forVerse(book: BibleBook, chapter: number, verse: number): MediaHit[] {
    const eintraege = this.index.get(verseKey(book, chapter, verse)) ?? [];
    return eintraege.map((eintrag) => ({
      ...eintrag,
      kind: mediaKind(eintrag.file),
      resolved: this.loeseAuf(eintrag.file),
      source: "index" as const,
    }));
  }

  /**
   * Löst einen Dateiverweis auf.
   *
   * Im Index kann ein voller Vault-Pfad stehen oder nur der Dateiname, wie
   * Obsidian ihn in `![[…]]` schreibt. Beides soll funktionieren.
   */
  loeseAuf(verweis: string, ausgehendVon = ""): TFile | null {
    const direkt = this.app.vault.getAbstractFileByPath(obsidianNormalizePath(verweis));
    if (direkt instanceof TFile) return direkt;
    return this.app.metadataCache.getFirstLinkpathDest(verweis, ausgehendVon);
  }

  /**
   * Trägt eine Datei zu einem Vers ein.
   *
   * Legt Datei und Ordner an, falls nötig. Bestehende Einträge bleiben
   * unangetastet — geschrieben wird durch Einfügen, nicht durch Neubau.
   */
  async verknuepfe(
    book: BibleBook,
    chapter: number,
    verse: number,
    datei: TFile,
    titel?: string,
  ): Promise<boolean> {
    const einstellungen = this.einstellungen();
    const pfad = obsidianNormalizePath(einstellungen.mediaIndexPath);

    try {
      await this.stelleOrdnerSicher(pfad);
    } catch (fehler) {
      new Notice(String(fehler));
      return false;
    }

    let indexDatei = this.indexDatei();
    if (!indexDatei) {
      indexDatei = await this.app.vault.create(pfad, emptyMediaIndex());
    }

    // Der Schlüssel wird in der kurzen, gut lesbaren Form geschrieben.
    const schluessel = formatRef(
      { book, chapter, startVerse: verse, endVerse: verse },
      true,
    );

    // Lesen, Einfügen und Schreiben in einem Zug: zwischen einem `read` und
    // einem `modify` liegt ein `await`, und in dieser Lücke ginge eine
    // Änderung von aussen verloren. Die Datei ist ausdrücklich zum Bearbeiten
    // von Hand gedacht und kann offen in einem Tab liegen.
    type Ausgang = "geschrieben" | "vorhanden" | "unsicher";
    let zustand = "geschrieben" as Ausgang;

    await this.app.vault.process(indexDatei, (vorher) => {
      const nachher = addMediaEntry(
        vorher,
        schluessel,
        datei.path,
        titel ?? fallbackTitle(datei.path),
      );

      if (nachher === vorher) {
        // Zwei Gründe können dahinterstecken: der Eintrag ist schon da, oder
        // der Einfüger hat sich vor einer Form gedrückt, die er nicht
        // beherrscht. Das muss unterschieden werden — sonst meldet das Plugin
        // „bereits verknüpft“, wo in Wahrheit nichts geschrieben wurde.
        zustand = hasMediaEntry(parseMediaIndex(vorher), schluessel, datei.path)
          ? "vorhanden"
          : "unsicher";
        return vorher;
      }

      // Der Einfüger arbeitet zeilenweise, damit Kommentare und eigene Felder
      // erhalten bleiben. Der Preis: er kann an von Hand geschriebenen
      // Sonderformen ungültiges YAML erzeugen. Lieber nichts schreiben als
      // die Frontmatter der Datei unlesbar machen.
      if (!istGueltigesYaml(nachher, schluessel, datei.path)) {
        zustand = "unsicher";
        return vorher;
      }

      return nachher;
    });

    if (zustand === "vorhanden") {
      new Notice("Diese Datei ist mit dem Vers bereits verknüpft.");
      return false;
    }
    if (zustand === "unsicher") {
      new Notice(
        `Der Medien-Index konnte nicht sicher ergänzt werden — die Frontmatter von ` +
          `${pfad} hat eine Form, die das Einfügen nicht beherrscht. Bitte den ` +
          `Eintrag von Hand ergänzen.`,
      );
      return false;
    }

    await this.reload();
    new Notice(`${datei.basename} mit ${schluessel} verknüpft.`);
    return true;
  }

  private async stelleOrdnerSicher(dateipfad: string): Promise<void> {
    const ordner = dateipfad.split("/").slice(0, -1).join("/");
    if (!ordner) return;
    const vorhanden = this.app.vault.getAbstractFileByPath(ordner);
    if (vorhanden instanceof TFolder) return;
    if (vorhanden) throw new Error(`${ordner} ist eine Datei, kein Ordner.`);
    await this.app.vault.createFolder(ordner);
  }
}

/**
 * Bleibt die Datei nach dem Einfügen lesbar — und steht der Eintrag drin?
 *
 * Geprüft wird mit Obsidians eigenem YAML-Leser, nicht mit dem genügsamen
 * Parser dieses Plugins. Ein Parser, der seinen eigenen Schreiber bestätigt,
 * bestätigt nur, dass beide dieselbe Fehlvorstellung haben.
 */
function istGueltigesYaml(markdown: string, schluessel: string, datei: string): boolean {
  const yaml = frontmatterOf(markdown);
  if (yaml === null) return false;

  let gelesen: unknown;
  try {
    gelesen = parseYaml(yaml);
  } catch {
    return false;
  }
  if (gelesen === null || typeof gelesen !== "object") return false;

  const block = (gelesen as Record<string, unknown>).media_attachments;
  if (block === null || typeof block !== "object") return false;

  const eintraege = (block as Record<string, unknown>)[schluessel];
  if (!Array.isArray(eintraege)) return false;

  return eintraege.some(
    (e) => e !== null && typeof e === "object" && (e as Record<string, unknown>).file === datei,
  );
}
