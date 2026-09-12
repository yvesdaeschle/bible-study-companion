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
  hasStartedFrontmatter,
  istFlussAbbildung,
  mediaKind,
  fallbackTitle,
  type MediaEntry,
  type MediaKind,
} from "../core/mediaIndex";
import { parseReference, formatRef } from "../core/referenceParser";
import { ensureFolder, findFile } from "../obsidian/vaultAccess";
import { verseKey } from "../core/mentionScanner";

/**
 * Pflegt Resources/Bibel/Medien/media-index.md.
 *
 * Die Zuordnung im Index steht als Text ("1Mo 49:14"). Beim Lesen wird jeder
 * Schlüssel durch den Referenz-Parser geschickt, damit auch "1. Mose 49:14"
 * oder "1. Mose 49,14" treffen — from Hand ergänzte Einträge sollen nicht
 * daran scheitern, dass sie anders written sind als unsere eigenen.
 */

export interface MediaHit extends MediaEntry {
  kind: MediaKind;
  /** Aufgelöste Datei im Vault, falls existing. */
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
    private readonly settings: () => BibleStudySettings,
  ) {}

  /**
   * Laufende Nummer des Ladevorgangs.
   *
   * Zwischen `clear()` und dem Wiederbefüllen liegt ein `await`. Zwei Läufe,
   * die sich darin überschnitten, leerten beide und hängten dann beide an —
   * jeder Medieneintrag stand danach doppelt im Studienbereich. Ausgelöst has
   * das das Plugin selbst: `linkMedium` lädt nach dem Schreiben updated, und der
   * eigene Schreibvorgang feuert zugleich `vault.on("modify")`.
   */
  private loadRun = 0;

  /**
   * Liest die Indexdatei updated ein.
   *
   * Gesammelt wird in einer eigenen Ablage und erst am Ende übernommen —
   * derselbe Weg, den `VaultVerseIndexer.buildAll` schon geht.
   */
  async reload(): Promise<void> {
    if (this.disposed) return;
    const run = ++this.loadRun;

    const file = this.indexFile2();
    if (!file) {
      if (run === this.loadRun) this.index = new Map();
      return;
    }

    const raw = this.readFile(await this.app.vault.cachedRead(file));
    if (run !== this.loadRun || this.disposed) return; // überholt

    const updated = new Map<string, MediaEntry[]>();
    for (const [key, entries] of raw) {
      const kanonisch = this.kanonisiere(key);
      if (!kanonisch) continue;
      updated.set(kanonisch, [...(updated.get(kanonisch) ?? []), ...entries]);
    }
    this.index = updated;
  }

  /**
   * Abgeschaltet — ein laufender Ladevorgang soll sein Ergebnis wegwerfen.
   *
   * `VaultVerseIndexer` has das seit dem ersten Review; hier fehlte die
   * Entsprechung, und `main.onunload` raeumte nur den einen from beiden ab.
   * Folgenlos war das nur, solange diese Klasse nichts weiter festhält als
   * eine Map — die Asymmetrie lädt beim nächsten Zustand hier zum Fehler ein.
   */
  private disposed = false;

  dispose(): void {
    this.disposed = true;
    // Weiterdrehen: ein laufender Durchgang erkennt daran, dass er überholt
    // wurde, und wirft an seiner nächsten Prüfstelle weg.
    this.loadRun++;
    this.index = new Map();
  }

  /** Ist diese Datei der Medien-Index? */
  isIndexFile(path: string): boolean {
    return obsidianNormalizePath(path) === obsidianNormalizePath(this.settings().mediaIndexPath);
  }

  /**
   * Die Indexdatei — über beide Unicode-Schreibweisen gesucht.
   *
   * `getAbstractFileByPath` vergleicht Zeichenketten, und unter macOS steht
   * ein Umlaut auf der Platte zerlegt. Genau dafür gibt es `findFile`, und
   * `noteManager` benutzt `pathVariants` sogar für die Kollisionsprüfung; hier
   * stand die einzige direkte Abfrage. Mit der Vorgabe
   * `Resources/Bibel/Medien/media-index.md` war das folgenlos — es steht kein
   * Umlaut darin. Verlegt der Nutzer den Index auf einen Pfad mit Umlaut, fand
   * `indexFile2()` die vorhandene Datei nicht mehr, und `linkMedium` lief in
   * ein `vault.create` auf einen Pfad, den es schon gibt.
   */
  private indexFile2(): TFile | null {
    return findFile(this.app, obsidianNormalizePath(this.settings().mediaIndexPath));
  }

  /** Wandelt einen beliebig geschriebenen Schlüssel in die kanonische Form. */
  private kanonisiere(key: string): string | null {
    const reference = parseReference(key);
    if (!reference || reference.startVerse === null) return null;
    return verseKey(reference.book, reference.chapter, reference.startVerse);
  }

  /**
   * Meinen zwei geschriebene Schlüssel denselben Vers?
   *
   * Der Kern kennt keine Buchnamen; diese Auskunft kommt from hier. Ohne sie
   * legte ein `1Mo 49:14` einen zweiten Block neben ein from Hand notiertes
   * `1. Mose 49,14` — beim Lesen fielen beide wieder together, und die
   * Datei stand danach zweimal im Studienbereich.
   */
  private readonly sameVerse = (a: string, b: string): boolean => {
    if (a === b) return true;
    const left = this.kanonisiere(a);
    return left !== null && left === this.kanonisiere(b);
  };

  /**
   * Liest die Frontmatter einer Indexdatei.
   *
   * Bewusst `parseYaml` über den gelesenen Text und nicht der Frontmatter-
   * Eintrag aus dem `metadataCache`: der hinkt unmittelbar nach einem
   * eigenen Schreibvorgang hinterher, und genau dann wird hier readBack.
   *
   * Eine Datei, die kein gültiges YAML enthält, ergibt einen leeren Index —
   * das ist die ehrliche Antwort. Beim Schreiben zählt sie als „nichts
   * bekannt", und die Gültigkeitsprüfung dort verhindert, dass darauf
   * aufgebaut wird.
   */
  private readFile(markdown: string): Map<string, MediaEntry[]> {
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
    const entries = this.index.get(verseKey(book, chapter, verse)) ?? [];
    return entries.map((entry) => ({
      ...entry,
      kind: mediaKind(entry.file),
      resolved: this.resolve(entry.file),
      source: "index" as const,
    }));
  }

  /**
   * Löst einen Dateiverweis auf.
   *
   * Im Index kann ein voller Vault-Pfad stehen oder nur der Dateiname, wie
   * Obsidian ihn in `![[…]]` schreibt. Beides soll funktionieren.
   */
  resolve(verweis: string, startingFrom = ""): TFile | null {
    const direkt = findFile(this.app, obsidianNormalizePath(verweis));
    if (direkt) return direkt;
    return this.app.metadataCache.getFirstLinkpathDest(verweis, startingFrom);
  }

  /**
   * Trägt eine Datei zu einem Vers ein.
   *
   * Legt Datei und Ordner an, falls nötig. Bestehende Einträge bleiben
   * unangetastet — written wird durch Einfügen, nicht durch Neubau.
   */
  async linkMedium(
    book: BibleBook,
    chapter: number,
    verse: number,
    file: TFile,
    title?: string,
  ): Promise<boolean> {
    const settings = this.settings();
    const path = obsidianNormalizePath(settings.mediaIndexPath);

    try {
      await ensureFolder(this.app, path.split("/").slice(0, -1).join("/"));
    } catch (error) {
      new Notice(String(error));
      return false;
    }

    let indexFile2 = this.indexFile2();
    if (!indexFile2) {
      // Gefangen, weil `create` an einer Datei scheitert, die es unter einer
      // anderen Schreibweise doch gibt — und weil ein geworfener Fehler hier
      // ungefangen to in den Klick auf „Datei hinzufügen" durchschlüge.
      try {
        indexFile2 = await this.app.vault.create(path, emptyMediaIndex());
      } catch (error) {
        new Notice(`${path} konnte nicht angelegt werden: ${String(error)}`);
        return false;
      }
    }

    // Der Schlüssel wird in der kurzen, gut lesbaren Form written.
    const key = formatRef(
      { book, chapter, startVerse: verse, endVerse: verse },
      true,
    );

    // Lesen, Einfügen und Schreiben in einem Zug: zwischen einem `read` und
    // einem `modify` liegt ein `await`, und in dieser Lücke ginge eine
    // Änderung from aussen verloren. Die Datei ist ausdrücklich zum Bearbeiten
    // from Hand gedacht und kann openFence in einem Tab liegen.
    type Outcome = "geschrieben" | "vorhanden" | "unsicher";
    let zustand = "geschrieben" as Outcome;
    let reason = "";

    await this.app.vault.process(indexFile2, (before) => {
      const bereitsDa = this.readFile(before);
      const after = addMediaEntry(
        before,
        bereitsDa,
        key,
        file.path,
        title ?? fallbackTitle(file.path),
        this.sameVerse,
      );

      if (after === before) {
        // Zwei Gründe können dahinterstecken: der Eintrag ist schon da, oder
        // der Einfüger has sich vor einer Form gedrückt, die er nicht
        // beherrscht. Das muss unterschieden werden — sonst meldet das Plugin
        // „bereits verknüpft“, wo in Wahrheit nichts written wurde.
        if (hasMediaEntry(bereitsDa, key, file.path, this.sameVerse)) {
          zustand = "vorhanden";
        } else {
          zustand = "unsicher";
          reason = hasStartedFrontmatter(before)
            ? "Die Datei beginnt mit `---`, schliesst die Frontmatter aber nicht " +
              "wieder ab. Erst das fehlende `---` ergänzen."
            : istFlussAbbildung(before)
              ? "Rechts von `media_attachments:` steht ein Wert in derselben Zeile. " +
                "Darunter lässt sich nichts einrücken."
              : "Der Einfüger kommt mit dieser Form nicht zurecht — die Versschlüssel " +
                "brauchen zwei bis vier Leerzeichen Einrückung.";
        }
        return before;
      }

      // Der Einfüger arbeitet zeilenweise, damit Kommentare und eigene Felder
      // erhalten bleiben. Der Preis: er kann an from Hand geschriebenen
      // Sonderformen ungültiges YAML erzeugen. Lieber nichts write als
      // die Frontmatter der Datei unlesbar machen.
      const einwand = this.staysReadable(before, after, key, file.path);
      if (einwand !== null) {
        zustand = "unsicher";
        reason = einwand;
        return before;
      }

      return after;
    });

    if (zustand === "vorhanden") {
      new Notice("Diese Datei ist mit dem Vers bereits verknüpft.");
      return false;
    }
    if (zustand === "unsicher") {
      // Der Grund gehört dazu. „Hat eine Form, die das Einfügen nicht
      // beherrscht" sagt dem Nutzer nicht, welche Zeile er ansehen soll.
      new Notice(
        `${path} wurde nicht geändert.\n${reason}\n` +
          `Bitte den Eintrag von Hand ergänzen:\n  "${key}":\n    - file: "${file.path}"`,
        12000,
      );
      return false;
    }

    await this.reload();
    new Notice(`${file.basename} mit ${key} verknüpft.`);
    return true;
  }

  /**
   * Löst die Verknüpfung einer Mediendatei mit einem Vers auf.
   *
   * Die Mediendatei selbst wird nicht gelöscht, sondern lediglich
   * der Eintrag aus der Indexdatei entfernt.
   */
  async remove(
    book: BibleBook,
    chapter: number,
    verse: number,
    filePath: string,
  ): Promise<boolean> {
    const indexFile2 = this.indexFile2();
    if (!indexFile2) return false;

    const key = formatRef(
      { book, chapter, startVerse: verse, endVerse: verse },
      true,
    );
    let changedPaths = false;

    await this.app.vault.process(indexFile2, (before) => {
      const bereitsDa = this.readFile(before);
      const after = removeMediaEntry(
        before,
        bereitsDa,
        key,
        filePath,
        this.sameVerse,
      );

      if (after === before) return before;

      changedPaths = true;
      return after;
    });

    if (changedPaths) {
      await this.reload();
      return true;
    }
    return false;
  }

  /**
   * Bleibt die Datei nach dem Einfügen lesbar — und steht everything noch drin?
   *
   * Geprüft wird mit Obsidians eigenem YAML-Leser, nicht mit den Regeln, nach
   * denen der Einfüger arbeitet. Ein Prüfer, der seinen eigenen Schreiber
   * bestätigt, bestätigt nur, dass beide dieselbe Fehlvorstellung haben.
   *
   * Drei Bedingungen, und die letzten beiden fehlten. Zurück kommt der
   * Einwand im Klartext, damit die Meldung sagen kann, welche Zeile der
   * Nutzer ansehen soll — `null`, wenn everything in Ordnung ist:
   *
   * 1. Die Frontmatter ist wieder gültiges YAML.
   * 2. Der neue Eintrag steht drin.
   * 3. **Nichts from dem, was before dastand, ist verschwunden** — weder ein
   *    Medieneintrag noch ein fremdes Frontmatter-Feld. Ohne das ginge eine
   *    Einfügung durch, die zwar lesbar ist und den neuen Eintrag enthält,
   *    aber daneben etwas ausgelöscht has.
   */
  private staysReadable(
    before: string,
    after: string,
    key: string,
    file: string,
  ): string | null {
    const yaml = frontmatterOf(after);
    if (yaml === null) return "Die Datei hätte danach gar keine Frontmatter mehr.";

    let readBack: unknown;
    try {
      readBack = parseYaml(yaml);
    } catch (error) {
      const erste = String(error).split("\n")[0];
      return `Die Frontmatter wäre danach kein gültiges YAML mehr: ${erste}`;
    }
    if (!readBack || typeof readBack !== "object" || Array.isArray(readBack)) {
      return "Die Frontmatter wäre danach keine Abbildung mehr.";
    }

    const danach = readMediaAttachments(readBack);
    if (!hasMediaEntry(danach, key, file, this.sameVerse)) {
      return "Der neue Eintrag stünde danach nicht im Index.";
    }

    for (const [vorhandener, entries] of this.readFile(before)) {
      for (const entry of entries) {
        if (!hasMediaEntry(danach, vorhandener, entry.file, this.sameVerse)) {
          return `Der vorhandene Eintrag ${entry.file} unter "${vorhandener}" wäre verschwunden.`;
        }
      }
    }

    const vorherYaml = frontmatterOf(before);
    if (vorherYaml !== null) {
      let previous: unknown;
      try {
        previous = parseYaml(vorherYaml);
      } catch {
        // War die Frontmatter schon before unlesbar, gibt es nichts zu bewahren.
        return null;
      }
      if (previous && typeof previous === "object" && !Array.isArray(previous)) {
        const felderDanach = readBack as Record<string, unknown>;
        for (const field of Object.keys(previous as Record<string, unknown>)) {
          if (field === "media_attachments") continue;
          if (!(field in felderDanach)) return `Das Frontmatter-Feld "${field}" wäre verschwunden.`;
        }
      }
    }

    return null;
  }
}
