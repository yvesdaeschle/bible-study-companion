import {
  App,
  Notice,
  TFile,
  normalizePath as obsidianNormalizePath,
  parseYaml,
} from "obsidian";
import type { BibleBook } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import {
  readMediaAttachments,
  hasMediaEntry,
  addMediaEntry,
  removeMediaEntry,
  emptyMediaIndex,
  frontmatterOf,
  hatAngefangeneFrontmatter,
  istFlussAbbildung,
  mediaKind,
  fallbackTitle,
  type MediaEntry,
  type MediaKind,
} from "../core/mediaIndex";
import { parseReference, formatRef } from "../core/referenceParser";
import { stelleOrdnerSicher, findFile } from "../obsidian/vaultAccess";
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

  /**
   * Laufende Nummer des Ladevorgangs.
   *
   * Zwischen `clear()` und dem Wiederbefüllen liegt ein `await`. Zwei Läufe,
   * die sich darin überschnitten, leerten beide und hängten dann beide an —
   * jeder Medieneintrag stand danach doppelt im Studienbereich. Ausgelöst hat
   * das das Plugin selbst: `verknuepfe` lädt nach dem Schreiben neu, und der
   * eigene Schreibvorgang feuert zugleich `vault.on("modify")`.
   */
  private ladeLauf = 0;

  /**
   * Liest die Indexdatei neu ein.
   *
   * Gesammelt wird in einer eigenen Ablage und erst am Ende übernommen —
   * derselbe Weg, den `VaultVerseIndexer.buildAll` schon geht.
   */
  async reload(): Promise<void> {
    if (this.abgemeldet) return;
    const lauf = ++this.ladeLauf;

    const datei = this.indexDatei();
    if (!datei) {
      if (lauf === this.ladeLauf) this.index = new Map();
      return;
    }

    const roh = this.lies(await this.app.vault.cachedRead(datei));
    if (lauf !== this.ladeLauf || this.abgemeldet) return; // überholt

    const neu = new Map<string, MediaEntry[]>();
    for (const [schluessel, eintraege] of roh) {
      const kanonisch = this.kanonisiere(schluessel);
      if (!kanonisch) continue;
      neu.set(kanonisch, [...(neu.get(kanonisch) ?? []), ...eintraege]);
    }
    this.index = neu;
  }

  /**
   * Abgeschaltet — ein laufender Ladevorgang soll sein Ergebnis wegwerfen.
   *
   * `VaultVerseIndexer` hat das seit dem ersten Review; hier fehlte die
   * Entsprechung, und `main.onunload` raeumte nur den einen von beiden ab.
   * Folgenlos war das nur, solange diese Klasse nichts weiter festhält als
   * eine Map — die Asymmetrie lädt beim nächsten Zustand hier zum Fehler ein.
   */
  private abgemeldet = false;

  dispose(): void {
    this.abgemeldet = true;
    // Weiterdrehen: ein laufender Durchgang erkennt daran, dass er überholt
    // wurde, und wirft an seiner nächsten Prüfstelle weg.
    this.ladeLauf++;
    this.index = new Map();
  }

  /** Ist diese Datei der Medien-Index? */
  istIndexDatei(pfad: string): boolean {
    return obsidianNormalizePath(pfad) === obsidianNormalizePath(this.einstellungen().mediaIndexPath);
  }

  /**
   * Die Indexdatei — über beide Unicode-Schreibweisen gesucht.
   *
   * `getAbstractFileByPath` vergleicht Zeichenketten, und unter macOS steht
   * ein Umlaut auf der Platte zerlegt. Genau dafür gibt es `findFile`, und
   * `noteManager` benutzt `pathVariants` sogar für die Kollisionsprüfung; hier
   * stand die einzige direkte Abfrage. Mit der Vorgabe
   * `Resources/Bibel/Medien/medien-index.md` war das folgenlos — es steht kein
   * Umlaut darin. Verlegt der Nutzer den Index auf einen Pfad mit Umlaut, fand
   * `indexDatei()` die vorhandene Datei nicht mehr, und `verknuepfe` lief in
   * ein `vault.create` auf einen Pfad, den es schon gibt.
   */
  private indexDatei(): TFile | null {
    return findFile(this.app, obsidianNormalizePath(this.einstellungen().mediaIndexPath));
  }

  /** Wandelt einen beliebig geschriebenen Schlüssel in die kanonische Form. */
  private kanonisiere(schluessel: string): string | null {
    const stelle = parseReference(schluessel);
    if (!stelle || stelle.startVerse === null) return null;
    return verseKey(stelle.book, stelle.chapter, stelle.startVerse);
  }

  /**
   * Meinen zwei geschriebene Schlüssel denselben Vers?
   *
   * Der Kern kennt keine Buchnamen; diese Auskunft kommt von hier. Ohne sie
   * legte ein `1Mo 49:14` einen zweiten Block neben ein von Hand notiertes
   * `1. Mose 49,14` — beim Lesen fielen beide wieder zusammen, und die
   * Datei stand danach zweimal im Studienbereich.
   */
  private readonly gleicherVers = (a: string, b: string): boolean => {
    if (a === b) return true;
    const links = this.kanonisiere(a);
    return links !== null && links === this.kanonisiere(b);
  };

  /**
   * Liest die Frontmatter einer Indexdatei.
   *
   * Bewusst `parseYaml` über den gelesenen Text und nicht der Frontmatter-
   * Eintrag aus dem `metadataCache`: der hinkt unmittelbar nach einem
   * eigenen Schreibvorgang hinterher, und genau dann wird hier gelesen.
   *
   * Eine Datei, die kein gültiges YAML enthält, ergibt einen leeren Index —
   * das ist die ehrliche Antwort. Beim Schreiben zählt sie als „nichts
   * bekannt", und die Gültigkeitsprüfung dort verhindert, dass darauf
   * aufgebaut wird.
   */
  private lies(markdown: string): Map<string, MediaEntry[]> {
    const yaml = frontmatterOf(markdown);
    if (yaml === null) return new Map();
    try {
      return readMediaAttachments(parseYaml(yaml));
    } catch {
      return new Map();
    }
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
    const direkt = findFile(this.app, obsidianNormalizePath(verweis));
    if (direkt) return direkt;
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
      await stelleOrdnerSicher(this.app, pfad.split("/").slice(0, -1).join("/"));
    } catch (fehler) {
      new Notice(String(fehler));
      return false;
    }

    let indexDatei = this.indexDatei();
    if (!indexDatei) {
      // Gefangen, weil `create` an einer Datei scheitert, die es unter einer
      // anderen Schreibweise doch gibt — und weil ein geworfener Fehler hier
      // ungefangen bis in den Klick auf „Datei hinzufügen" durchschlüge.
      try {
        indexDatei = await this.app.vault.create(pfad, emptyMediaIndex());
      } catch (fehler) {
        new Notice(`${pfad} konnte nicht angelegt werden: ${String(fehler)}`);
        return false;
      }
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
    let grund = "";

    await this.app.vault.process(indexDatei, (vorher) => {
      const bereitsDa = this.lies(vorher);
      const nachher = addMediaEntry(
        vorher,
        bereitsDa,
        schluessel,
        datei.path,
        titel ?? fallbackTitle(datei.path),
        this.gleicherVers,
      );

      if (nachher === vorher) {
        // Zwei Gründe können dahinterstecken: der Eintrag ist schon da, oder
        // der Einfüger hat sich vor einer Form gedrückt, die er nicht
        // beherrscht. Das muss unterschieden werden — sonst meldet das Plugin
        // „bereits verknüpft“, wo in Wahrheit nichts geschrieben wurde.
        if (hasMediaEntry(bereitsDa, schluessel, datei.path, this.gleicherVers)) {
          zustand = "vorhanden";
        } else {
          zustand = "unsicher";
          grund = hatAngefangeneFrontmatter(vorher)
            ? "Die Datei beginnt mit `---`, schliesst die Frontmatter aber nicht " +
              "wieder ab. Erst das fehlende `---` ergänzen."
            : istFlussAbbildung(vorher)
              ? "Rechts von `media_attachments:` steht ein Wert in derselben Zeile. " +
                "Darunter lässt sich nichts einrücken."
              : "Der Einfüger kommt mit dieser Form nicht zurecht — die Versschlüssel " +
                "brauchen zwei bis vier Leerzeichen Einrückung.";
        }
        return vorher;
      }

      // Der Einfüger arbeitet zeilenweise, damit Kommentare und eigene Felder
      // erhalten bleiben. Der Preis: er kann an von Hand geschriebenen
      // Sonderformen ungültiges YAML erzeugen. Lieber nichts schreiben als
      // die Frontmatter der Datei unlesbar machen.
      const einwand = this.bleibtLesbar(vorher, nachher, schluessel, datei.path);
      if (einwand !== null) {
        zustand = "unsicher";
        grund = einwand;
        return vorher;
      }

      return nachher;
    });

    if (zustand === "vorhanden") {
      new Notice("Diese Datei ist mit dem Vers bereits verknüpft.");
      return false;
    }
    if (zustand === "unsicher") {
      // Der Grund gehört dazu. „Hat eine Form, die das Einfügen nicht
      // beherrscht" sagt dem Nutzer nicht, welche Zeile er ansehen soll.
      new Notice(
        `${pfad} wurde nicht geändert.\n${grund}\n` +
          `Bitte den Eintrag von Hand ergänzen:\n  "${schluessel}":\n    - file: "${datei.path}"`,
        12000,
      );
      return false;
    }

    await this.reload();
    new Notice(`${datei.basename} mit ${schluessel} verknüpft.`);
    return true;
  }

  /**
   * Löst die Verknüpfung einer Mediendatei mit einem Vers auf.
   *
   * Die Mediendatei selbst wird nicht gelöscht, sondern lediglich
   * der Eintrag aus der Indexdatei entfernt.
   */
  async entferne(
    book: BibleBook,
    chapter: number,
    verse: number,
    dateiPfad: string,
  ): Promise<boolean> {
    const indexDatei = this.indexDatei();
    if (!indexDatei) return false;

    const schluessel = formatRef(
      { book, chapter, startVerse: verse, endVerse: verse },
      true,
    );
    let geaendert = false;

    await this.app.vault.process(indexDatei, (vorher) => {
      const bereitsDa = this.lies(vorher);
      const nachher = removeMediaEntry(
        vorher,
        bereitsDa,
        schluessel,
        dateiPfad,
        this.gleicherVers,
      );

      if (nachher === vorher) return vorher;

      geaendert = true;
      return nachher;
    });

    if (geaendert) {
      await this.reload();
      new Notice(`Verknüpfung von ${schluessel} entfernt.`);
      return true;
    }
    return false;
  }

  /**
   * Bleibt die Datei nach dem Einfügen lesbar — und steht alles noch drin?
   *
   * Geprüft wird mit Obsidians eigenem YAML-Leser, nicht mit den Regeln, nach
   * denen der Einfüger arbeitet. Ein Prüfer, der seinen eigenen Schreiber
   * bestätigt, bestätigt nur, dass beide dieselbe Fehlvorstellung haben.
   *
   * Drei Bedingungen, und die letzten beiden fehlten. Zurück kommt der
   * Einwand im Klartext, damit die Meldung sagen kann, welche Zeile der
   * Nutzer ansehen soll — `null`, wenn alles in Ordnung ist:
   *
   * 1. Die Frontmatter ist wieder gültiges YAML.
   * 2. Der neue Eintrag steht drin.
   * 3. **Nichts von dem, was vorher dastand, ist verschwunden** — weder ein
   *    Medieneintrag noch ein fremdes Frontmatter-Feld. Ohne das ginge eine
   *    Einfügung durch, die zwar lesbar ist und den neuen Eintrag enthält,
   *    aber daneben etwas ausgelöscht hat.
   */
  private bleibtLesbar(
    vorher: string,
    nachher: string,
    schluessel: string,
    datei: string,
  ): string | null {
    const yaml = frontmatterOf(nachher);
    if (yaml === null) return "Die Datei hätte danach gar keine Frontmatter mehr.";

    let gelesen: unknown;
    try {
      gelesen = parseYaml(yaml);
    } catch (fehler) {
      const erste = String(fehler).split("\n")[0];
      return `Die Frontmatter wäre danach kein gültiges YAML mehr: ${erste}`;
    }
    if (!gelesen || typeof gelesen !== "object" || Array.isArray(gelesen)) {
      return "Die Frontmatter wäre danach keine Abbildung mehr.";
    }

    const danach = readMediaAttachments(gelesen);
    if (!hasMediaEntry(danach, schluessel, datei, this.gleicherVers)) {
      return "Der neue Eintrag stünde danach nicht im Index.";
    }

    for (const [vorhandener, eintraege] of this.lies(vorher)) {
      for (const eintrag of eintraege) {
        if (!hasMediaEntry(danach, vorhandener, eintrag.file, this.gleicherVers)) {
          return `Der vorhandene Eintrag ${eintrag.file} unter "${vorhandener}" wäre verschwunden.`;
        }
      }
    }

    const vorherYaml = frontmatterOf(vorher);
    if (vorherYaml !== null) {
      let alt: unknown;
      try {
        alt = parseYaml(vorherYaml);
      } catch {
        // War die Frontmatter schon vorher unlesbar, gibt es nichts zu bewahren.
        return null;
      }
      if (alt && typeof alt === "object" && !Array.isArray(alt)) {
        const felderDanach = gelesen as Record<string, unknown>;
        for (const feld of Object.keys(alt as Record<string, unknown>)) {
          if (feld === "media_attachments") continue;
          if (!(feld in felderDanach)) return `Das Frontmatter-Feld "${feld}" wäre verschwunden.`;
        }
      }
    }

    return null;
  }
}
