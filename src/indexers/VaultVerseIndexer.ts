import { App, TFile, type EventRef } from "obsidian";
import type { BibleBook } from "../core/types";
import type { BibleStudySettings } from "../core/settings";
import { findMentions, mentionKeys, verseKey, type Mention } from "../core/mentionScanner";
import { extractSnippet, type Snippet } from "../core/snippetExtractor";
import {
  isInsideBibleFolder,
  isInsideExcludedFolder,
  normalizePath,
} from "../core/pathResolver";
import { parseReference } from "../core/referenceParser";
import { parseNoteFileName } from "../core/noteNaming";

/**
 * Hält fest, welche Notiz welchen Vers erwähnt.
 *
 * Der Aufbau läuft einmal beim Start und danach nur noch für die Datei, die
 * sich geändert hat. Ein vollständiger Durchlauf über den Vault bei jedem
 * Tastendruck wäre bei wachsender Notizmenge schnell spürbar.
 *
 * Bibeldateien bleiben aussen vor — sonst zitierte jeder Vers sich selbst
 * über die Navigationszeile seines Kapitels.
 */

/**
 * Der Pfad, unter dem ein Eintrag in den Index gekommen ist.
 *
 * Nicht dasselbe wie `file.path`: Obsidian benennt die TFile-Instanz an Ort
 * und Stelle um, der `rename`-Rückruf bekommt den alten Pfad nur als zweites
 * Argument. Wer beim Aufräumen gegen `file.path` vergleicht, findet nach einem
 * Umbenennen nichts mehr — der Altbestand blieb liegen, die Datei wurde
 * daneben ein zweites Mal eingetragen, und das Abzeichen zeigte 4 statt 2.
 *
 * `file` bleibt trotzdem die lebende Instanz: zum Öffnen und Anzeigen will
 * man den neuen Pfad. Nur das Aufräumen geht über `quellpfad`.
 */
interface Herkunft {
  quellpfad: string;
}

export interface MentionHit extends Herkunft {
  file: TFile;
  mention: Mention;
  snippet: Snippet;
}

export interface VerseNoteHit extends Herkunft {
  file: TFile;
  /** Wortlaut der Markierung aus dem Frontmatter, falls existing. */
  highlight?: string;
}

export class VaultVerseIndexer {
  /** Versschlüssel → Erwähnungen in gewöhnlichen Notizen. */
  private mentions = new Map<string, MentionHit[]>();
  /** Versschlüssel → eigene Versnotizen. */
  private notes = new Map<string, VerseNoteHit[]>();
  /** Datei → Versschlüssel, damit eine Änderung gezielt aufräumen kann. */
  private fileKeys = new Map<string, string[]>();

  private pendingTimer: number | null = null;
  /**
   * Laufende Nummer des Gesamtaufbaus.
   *
   * `buildAll` leert die Maps und fuellt sie in einer Schleife mit `await`
   * wieder. Zwei ueberlappende Laeufe — etwa `onLayoutReady` und der
   * entprellte Neuaufbau nach einer Pfadaenderung — loeschten einander nicht,
   * sondern trugen beide ein: jede Erwaehnung stand danach doppelt im Index,
   * das Abzeichen neben der Versnummer zeigte 4 statt 2.
   */
  private buildRun = 0;
  private changedPaths = new Set<string>();
  /**
   * Zuhörer für Index-Änderungen.
   *
   * Eine Menge, kein einzelner Rückruf: die Bibel-Ansicht lässt sich mehrfach
   * öffnen — etwa in der Seitenleiste und in einem Tab. Mit nur einem Platz
   * bekäme davon jeweils nur die zuletzt geöffnete etwas mit.
   */
  private listeners = new Set<() => void>();

  constructor(
    private readonly app: App,
    private readonly settings: () => BibleStudySettings,
  ) {}

  /** Meldet einen Zuhörer an; die Rückgabe meldet ihn wieder ab. */
  onUpdate(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  private notifyListeners(): void {
    for (const callback of this.listeners) callback();
  }

  /**
   * Baut den Index einmal vollständig auf.
   *
   * Gesammelt wird in eigenen Maps und erst am Ende übernommen. Damit ist der
   * Aufbau abbrechbar: startet währenddessen ein neuerer Lauf, verwirft der
   * ältere sein Ergebnis, statt es dazuzumischen.
   *
   * Gereiht wie `processQueue`, und aus demselben Grund. Beide waren gegen sich
   * selbst geschützt und gegeneinander nicht: `buildAll` sammelt in eigene
   * Maps und übernimmt sie am Ende, und alles, was ein entprellter Durchgang
   * inzwischen in die *laufenden* Maps written hatte, war danach weg. Eine
   * während des Neuaufbaus gelöschte Notiz kam als Erwähnung zurück, eine
   * geänderte verlor ihre Änderung — to die Datei erneut angefasst wurde.
   */
  async buildAll(): Promise<void> {
    this.queue = this.queue.then(() => this.buildEverything()).catch(() => undefined);
    await this.queue;
  }

  /**
   * Pfade, die sich während eines laufenden Gesamtaufbaus geändert haben.
   *
   * Die Reihe allein genügt nicht: `delete` und `rename` greifen sofort in die
   * laufenden Maps, damit die Ansicht nicht auf eine gelöschte Datei zeigt.
   * Was dabei anfällt, muss der Neuaufbau nachziehen — sein eigener Stand ist
   * an der Stelle älter.
   */
  private changedDuringBuild: string[] = [];
  private buildRunning = false;

  private async buildEverything(): Promise<void> {
    if (this.disposed) return;
    const run = ++this.buildRun;
    this.buildRunning = true;
    this.changedDuringBuild = [];

    const mentions = new Map<string, MentionHit[]>();
    const notes = new Map<string, VerseNoteHit[]>();
    const fileKeys = new Map<string, string[]>();

    // Der Vault wird in Häppchen settled, damit die Oberfläche zwischen
    // den Blöcken atmen kann — bei einigen tausend Notizen ist das spürbar.
    const dateien = this.app.vault.getMarkdownFiles();
    for (let i = 0; i < dateien.length; i++) {
      await this.indexFileInto(dateien[i], mentions, notes, fileKeys);
      if (i % 50 === 49) {
        await new Promise((weiter) => window.setTimeout(weiter, 0));
        if (run !== this.buildRun) return; // überholt
      }
    }
    if (run !== this.buildRun || this.disposed) return;

    this.mentions = mentions;
    this.notes = notes;
    this.fileKeys = fileKeys;
    this.buildRunning = false;

    // Was während des Aufbaus hereinkam, steht in seinem Ergebnis noch nicht.
    for (const path of this.changedDuringBuild) {
      const file = this.app.vault.getAbstractFileByPath(path);
      this.remove(path);
      if (file instanceof TFile && file.extension === "md") await this.indexFile(file);
    }
    this.changedDuringBuild = [];
    this.notifyListeners();
  }

  /** Hängt sich an die Vault-Ereignisse. Rückgabe für registerEvent(). */
  events(): EventRef[] {
    return [
      this.app.vault.on("modify", (file) => {
        if (file instanceof TFile) this.enqueue(file.path);
      }),
      this.app.vault.on("create", (file) => {
        if (file instanceof TFile) this.enqueue(file.path);
      }),
      this.app.vault.on("delete", (file) => {
        if (file instanceof TFile) {
          this.remove(file.path);
          this.rememberForBuild(file.path);
          this.notifyListeners();
        }
      }),
      this.app.vault.on("rename", (file, alterPfad) => {
        this.remove(alterPfad);
        this.rememberForBuild(alterPfad);
        if (file instanceof TFile) this.enqueue(file.path);
      }),
    ];
  }

  /**
   * Abgeschaltet — laufende Durchgänge sollen ihr Ergebnis wegwerfen.
   *
   * `dispose()` löschte nur den Zeitgeber. Ein `buildAll`, das beim Abschalten
   * mitten in mehreren tausend Dateien stand, las sie zu Ende und übernahm
   * danach noch seine Maps. Beim Neuladen des Plugins lief dieser Durchgang
   * neben dem des frischen Exemplars weiter.
   */
  private disposed = false;

  dispose(): void {
    this.disposed = true;
    // Beide Zähler weiterdrehen: laufende Durchgänge erkennen daran, dass sie
    // überholt wurden, und brechen an ihrer nächsten Prüfstelle ab.
    this.buildRun++;
    if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    this.batchStartedAt = null;
    this.changedPaths.clear();
    this.changedDuringBuild = [];
    this.buildRunning = false;
    this.listeners.clear();
  }

  /**
   * Sammelt Änderungen und arbeitet sie gebündelt ab.
   *
   * Beim Tippen feuert `modify` im Sekundentakt; ohne diese Verzögerung liefe
   * der Index bei jedem Anschlag mit.
   */
  /** Hält einen Pfad fest, damit ein laufender Gesamtaufbau ihn nachzieht. */
  private rememberForBuild(path: string): void {
    if (this.buildRunning) this.changedDuringBuild.push(path);
  }

  private enqueue(path: string): void {
    if (this.disposed) return;
    this.changedPaths.add(path);
    this.rememberForBuild(path);
    // Obergrenze: Zieht eine Synchronisation hunderte Dateien mit weniger als
    // 600 ms Abstand herein, setzte sich der Zähler immer wieder zurück und
    // feuerte to zum Ende des Sturms gar nicht — der Index bliebe previous.
    if (this.batchStartedAt === null) this.batchStartedAt = Date.now();
    if (Date.now() - this.batchStartedAt >= 5000) {
      if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
      this.schedule();
      return;
    }

    if (this.pendingTimer !== null) window.clearTimeout(this.pendingTimer);
    this.pendingTimer = window.setTimeout(() => this.schedule(), 600);
  }

  /** Wann die aktuelle Sammelphase begonnen hat. */
  private batchStartedAt: number | null = null;

  /**
   * Was gerade settled wird — Durchgänge laufen nacheinander, nie parallel.
   *
   * `buildAll` und `MediaIndexManager.reload` haben je eine Laufnummer, weil
   * zwei überlappende Läufe dort jede Erwähnung verdoppelten. `processQueue` hatte
   * keine, und es hat dasselbe Problem: es entfernt eine Datei aus dem Index
   * und trägt sie nach einem `await` wieder ein. Setzt ein zweiter Durchgang
   * dazwischen auf, findet dessen `remove` nichts mehr zum Aufräumen — beide
   * tragen ein, und das Abzeichen neben der Versnummer zeigt 2 statt 1.
   *
   * Eine Laufnummer würde hier nur *einen* der beiden Durchgänge verwerfen und
   * damit Änderungen fallen lassen. Sie zu reihen ist richtiger: der zweite
   * beginnt, wenn der erste fertig ist, und nimmt mit, was inzwischen
   * aufgelaufen ist.
   */
  private queue: Promise<void> = Promise.resolve();

  private schedule(): void {
    if (this.disposed) return;
    this.queue = this.queue.then(() => this.processQueue()).catch(() => undefined);
  }

  /** Nur für Tests: wartet, to die gereihten Durchgänge durch sind. */
  async settled(): Promise<void> {
    await this.queue;
  }

  private async processQueue(): Promise<void> {
    if (this.disposed) return;
    this.pendingTimer = null;
    this.batchStartedAt = null;
    const pfade = [...this.changedPaths];
    this.changedPaths.clear();

    for (const path of pfade) {
      const file = this.app.vault.getAbstractFileByPath(path);
      this.remove(path);
      if (file instanceof TFile && file.extension === "md") {
        await this.indexFile(file);
      }
      if (this.disposed) return;
    }
    this.notifyListeners();
  }

  private remove(path: string): void {
    const schluessel = this.fileKeys.get(path);
    if (!schluessel) return;

    for (const s of schluessel) {
      const erwaehnungen = this.mentions.get(s);
      if (erwaehnungen) {
        const uebrig = erwaehnungen.filter((e) => e.quellpfad !== path);
        if (uebrig.length) this.mentions.set(s, uebrig);
        else this.mentions.delete(s);
      }
      const notizen = this.notes.get(s);
      if (notizen) {
        const uebrig = notizen.filter((n) => n.quellpfad !== path);
        if (uebrig.length) this.notes.set(s, uebrig);
        else this.notes.delete(s);
      }
    }
    this.fileKeys.delete(path);
  }

  private async indexFile(file: TFile): Promise<void> {
    await this.indexFileInto(file, this.mentions, this.notes, this.fileKeys);
  }

  /**
   * Trägt eine Datei in die angegebenen Ablagen ein.
   *
   * Die Ablagen kommen from aussen, damit `buildAll` in eigene Maps sammeln
   * kann, ohne den laufenden Index anzufassen.
   */
  private async indexFileInto(
    file: TFile,
    mentions: Map<string, MentionHit[]>,
    notes: Map<string, VerseNoteHit[]>,
    fileKeys: Map<string, string[]>,
  ): Promise<void> {
    const settings = this.settings();
    if (isInsideBibleFolder(file.path, settings.bibleFolder)) return;
    if (isInsideExcludedFolder(file.path, settings.excludedFolders)) return;

    const schluessel: string[] = [];

    // Eigene Versnotiz? Erkennbar am Frontmatter-Feld `verse`.
    const notizSchluessel = this.verseNoteKey(file);
    if (notizSchluessel) {
      const kopfdaten = this.app.metadataCache.getFileCache(file)?.frontmatter;
      const entry: VerseNoteHit = { file: file, quellpfad: file.path };
      const markierung = kopfdaten?.highlight;
      if (typeof markierung === "string" && markierung) entry.highlight = markierung;

      const list = notes.get(notizSchluessel) ?? [];
      list.push(entry);
      notes.set(notizSchluessel, list);
      schluessel.push(notizSchluessel);
    }

    // Erwähnungen im Fliesstext und in Wiki-Links.
    const content = await this.app.vault.cachedRead(file);
    // Fundstellen im Frontmatter werden übergangen: der Studienbereich zeigt
    // den Absatz um die Stelle herum, und das Frontmatter zeigt er nicht.
    for (const erwaehnung of findMentions(content, { skipFrontmatter: true })) {
      const snippet = extractSnippet(content, erwaehnung.offset, erwaehnung.matchText.length);
      for (const s of mentionKeys(erwaehnung)) {
        // Die Versnotiz selbst soll nicht auch als Erwähnung auftauchen.
        if (s === notizSchluessel) continue;
        const list = mentions.get(s) ?? [];
        list.push({ file: file, quellpfad: file.path, mention: erwaehnung, snippet: snippet });
        mentions.set(s, list);
        schluessel.push(s);
      }
    }

    if (schluessel.length) fileKeys.set(file.path, schluessel);
  }

  /** Liest aus dem Frontmatter, auf welchen Vers eine Notiz sich bezieht. */
  private verseNoteKey(file: TFile): string | null {
    const folder = normalizePath(this.settings().studyNotesFolder);
    if (!normalizePath(file.path).startsWith(`${folder}/`)) return null;

    const kopfdaten = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const field = kopfdaten?.verse;

    if (typeof field === "string") {
      // Das Feld enthält einen Wiki-Link: [[1. Mose 49#14|1Mo 49:14]]
      const target = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/.exec(field)?.[1] ?? field;
      const reference = parseReference(target);
      if (reference?.startVerse != null) {
        return verseKey(reference.book, reference.chapter, reference.startVerse);
      }
    }

    // Kein oder unbrauchbares Frontmatter: der Dateiname trägt die Stelle
    // ebenfalls. Das rettet from Hand angelegte Notizen und solche aus einem
    // Vorgänger-Plugin, statt sie als blosse Erwähnung abzutun.
    const ausName = parseNoteFileName(file.basename);
    if (ausName?.startVerse != null) {
      return verseKey(ausName.book, ausName.chapter, ausName.startVerse);
    }

    return null;
  }

  // -------------------------------------------------------------- Abfragen

  mentionsFor(book: BibleBook, chapter: number, verse: number): MentionHit[] {
    return this.mentions.get(verseKey(book, chapter, verse)) ?? [];
  }

  notesFor(book: BibleBook, chapter: number, verse: number): VerseNoteHit[] {
    return this.notes.get(verseKey(book, chapter, verse)) ?? [];
  }

  /** Gesamtzahl für das Abzeichen neben der Versnummer. */
  countFor(book: BibleBook, chapter: number, verse: number): number {
    const s = verseKey(book, chapter, verse);
    return (this.mentions.get(s)?.length ?? 0) + (this.notes.get(s)?.length ?? 0);
  }
}
