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
  /** Wortlaut der Markierung aus dem Frontmatter, falls vorhanden. */
  highlight?: string;
}

export class VaultVerseIndexer {
  /** Versschlüssel → Erwähnungen in gewöhnlichen Notizen. */
  private mentions = new Map<string, MentionHit[]>();
  /** Versschlüssel → eigene Versnotizen. */
  private notes = new Map<string, VerseNoteHit[]>();
  /** Datei → Versschlüssel, damit eine Änderung gezielt aufräumen kann. */
  private dateiSchluessel = new Map<string, string[]>();

  private wartend: number | null = null;
  /**
   * Laufende Nummer des Gesamtaufbaus.
   *
   * `buildAll` leert die Maps und fuellt sie in einer Schleife mit `await`
   * wieder. Zwei ueberlappende Laeufe — etwa `onLayoutReady` und der
   * entprellte Neuaufbau nach einer Pfadaenderung — loeschten einander nicht,
   * sondern trugen beide ein: jede Erwaehnung stand danach doppelt im Index,
   * das Abzeichen neben der Versnummer zeigte 4 statt 2.
   */
  private aufbauLauf = 0;
  private geaendert = new Set<string>();
  /**
   * Zuhörer für Index-Änderungen.
   *
   * Eine Menge, kein einzelner Rückruf: die Bibel-Ansicht lässt sich mehrfach
   * öffnen — etwa in der Seitenleiste und in einem Tab. Mit nur einem Platz
   * bekäme davon jeweils nur die zuletzt geöffnete etwas mit.
   */
  private zuhoerer = new Set<() => void>();

  constructor(
    private readonly app: App,
    private readonly einstellungen: () => BibleStudySettings,
  ) {}

  /** Meldet einen Zuhörer an; die Rückgabe meldet ihn wieder ab. */
  onUpdate(rueckruf: () => void): () => void {
    this.zuhoerer.add(rueckruf);
    return () => this.zuhoerer.delete(rueckruf);
  }

  private melde(): void {
    for (const rueckruf of this.zuhoerer) rueckruf();
  }

  /**
   * Baut den Index einmal vollständig auf.
   *
   * Gesammelt wird in eigenen Maps und erst am Ende übernommen. Damit ist der
   * Aufbau abbrechbar: startet währenddessen ein neuerer Lauf, verwirft der
   * ältere sein Ergebnis, statt es dazuzumischen.
   *
   * Gereiht wie `arbeiteAb`, und aus demselben Grund. Beide waren gegen sich
   * selbst geschützt und gegeneinander nicht: `buildAll` sammelt in eigene
   * Maps und übernimmt sie am Ende, und alles, was ein entprellter Durchgang
   * inzwischen in die *laufenden* Maps geschrieben hatte, war danach weg. Eine
   * während des Neuaufbaus gelöschte Notiz kam als Erwähnung zurück, eine
   * geänderte verlor ihre Änderung — bis die Datei erneut angefasst wurde.
   */
  async buildAll(): Promise<void> {
    this.reihe = this.reihe.then(() => this.baueAlles()).catch(() => undefined);
    await this.reihe;
  }

  /**
   * Pfade, die sich während eines laufenden Gesamtaufbaus geändert haben.
   *
   * Die Reihe allein genügt nicht: `delete` und `rename` greifen sofort in die
   * laufenden Maps, damit die Ansicht nicht auf eine gelöschte Datei zeigt.
   * Was dabei anfällt, muss der Neuaufbau nachziehen — sein eigener Stand ist
   * an der Stelle älter.
   */
  private waehrendAufbau: string[] = [];
  private aufbauLaeuft = false;

  private async baueAlles(): Promise<void> {
    if (this.abgemeldet) return;
    const lauf = ++this.aufbauLauf;
    this.aufbauLaeuft = true;
    this.waehrendAufbau = [];

    const mentions = new Map<string, MentionHit[]>();
    const notes = new Map<string, VerseNoteHit[]>();
    const dateiSchluessel = new Map<string, string[]>();

    // Der Vault wird in Häppchen abgearbeitet, damit die Oberfläche zwischen
    // den Blöcken atmen kann — bei einigen tausend Notizen ist das spürbar.
    const dateien = this.app.vault.getMarkdownFiles();
    for (let i = 0; i < dateien.length; i++) {
      await this.indiziereIn(dateien[i], mentions, notes, dateiSchluessel);
      if (i % 50 === 49) {
        await new Promise((weiter) => window.setTimeout(weiter, 0));
        if (lauf !== this.aufbauLauf) return; // überholt
      }
    }
    if (lauf !== this.aufbauLauf || this.abgemeldet) return;

    this.mentions = mentions;
    this.notes = notes;
    this.dateiSchluessel = dateiSchluessel;
    this.aufbauLaeuft = false;

    // Was während des Aufbaus hereinkam, steht in seinem Ergebnis noch nicht.
    for (const pfad of this.waehrendAufbau) {
      const datei = this.app.vault.getAbstractFileByPath(pfad);
      this.entferne(pfad);
      if (datei instanceof TFile && datei.extension === "md") await this.indiziere(datei);
    }
    this.waehrendAufbau = [];
    this.melde();
  }

  /** Hängt sich an die Vault-Ereignisse. Rückgabe für registerEvent(). */
  events(): EventRef[] {
    return [
      this.app.vault.on("modify", (datei) => {
        if (datei instanceof TFile) this.vormerken(datei.path);
      }),
      this.app.vault.on("create", (datei) => {
        if (datei instanceof TFile) this.vormerken(datei.path);
      }),
      this.app.vault.on("delete", (datei) => {
        if (datei instanceof TFile) {
          this.entferne(datei.path);
          this.merkeFuerAufbau(datei.path);
          this.melde();
        }
      }),
      this.app.vault.on("rename", (datei, alterPfad) => {
        this.entferne(alterPfad);
        this.merkeFuerAufbau(alterPfad);
        if (datei instanceof TFile) this.vormerken(datei.path);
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
  private abgemeldet = false;

  dispose(): void {
    this.abgemeldet = true;
    // Beide Zähler weiterdrehen: laufende Durchgänge erkennen daran, dass sie
    // überholt wurden, und brechen an ihrer nächsten Prüfstelle ab.
    this.aufbauLauf++;
    if (this.wartend !== null) window.clearTimeout(this.wartend);
    this.wartend = null;
    this.seitWann = null;
    this.geaendert.clear();
    this.waehrendAufbau = [];
    this.aufbauLaeuft = false;
    this.zuhoerer.clear();
  }

  /**
   * Sammelt Änderungen und arbeitet sie gebündelt ab.
   *
   * Beim Tippen feuert `modify` im Sekundentakt; ohne diese Verzögerung liefe
   * der Index bei jedem Anschlag mit.
   */
  /** Hält einen Pfad fest, damit ein laufender Gesamtaufbau ihn nachzieht. */
  private merkeFuerAufbau(pfad: string): void {
    if (this.aufbauLaeuft) this.waehrendAufbau.push(pfad);
  }

  private vormerken(pfad: string): void {
    if (this.abgemeldet) return;
    this.geaendert.add(pfad);
    this.merkeFuerAufbau(pfad);
    // Obergrenze: Zieht eine Synchronisation hunderte Dateien mit weniger als
    // 600 ms Abstand herein, setzte sich der Zähler immer wieder zurück und
    // feuerte bis zum Ende des Sturms gar nicht — der Index bliebe alt.
    if (this.seitWann === null) this.seitWann = Date.now();
    if (Date.now() - this.seitWann >= 5000) {
      if (this.wartend !== null) window.clearTimeout(this.wartend);
      this.wartend = null;
      this.plane();
      return;
    }

    if (this.wartend !== null) window.clearTimeout(this.wartend);
    this.wartend = window.setTimeout(() => this.plane(), 600);
  }

  /** Wann die aktuelle Sammelphase begonnen hat. */
  private seitWann: number | null = null;

  /**
   * Was gerade abgearbeitet wird — Durchgänge laufen nacheinander, nie parallel.
   *
   * `buildAll` und `MediaIndexManager.reload` haben je eine Laufnummer, weil
   * zwei überlappende Läufe dort jede Erwähnung verdoppelten. `arbeiteAb` hatte
   * keine, und es hat dasselbe Problem: es entfernt eine Datei aus dem Index
   * und trägt sie nach einem `await` wieder ein. Setzt ein zweiter Durchgang
   * dazwischen auf, findet dessen `entferne` nichts mehr zum Aufräumen — beide
   * tragen ein, und das Abzeichen neben der Versnummer zeigt 2 statt 1.
   *
   * Eine Laufnummer würde hier nur *einen* der beiden Durchgänge verwerfen und
   * damit Änderungen fallen lassen. Sie zu reihen ist richtiger: der zweite
   * beginnt, wenn der erste fertig ist, und nimmt mit, was inzwischen
   * aufgelaufen ist.
   */
  private reihe: Promise<void> = Promise.resolve();

  private plane(): void {
    if (this.abgemeldet) return;
    this.reihe = this.reihe.then(() => this.arbeiteAb()).catch(() => undefined);
  }

  /** Nur für Tests: wartet, bis die gereihten Durchgänge durch sind. */
  async abgearbeitet(): Promise<void> {
    await this.reihe;
  }

  private async arbeiteAb(): Promise<void> {
    if (this.abgemeldet) return;
    this.wartend = null;
    this.seitWann = null;
    const pfade = [...this.geaendert];
    this.geaendert.clear();

    for (const pfad of pfade) {
      const datei = this.app.vault.getAbstractFileByPath(pfad);
      this.entferne(pfad);
      if (datei instanceof TFile && datei.extension === "md") {
        await this.indiziere(datei);
      }
      if (this.abgemeldet) return;
    }
    this.melde();
  }

  private entferne(pfad: string): void {
    const schluessel = this.dateiSchluessel.get(pfad);
    if (!schluessel) return;

    for (const s of schluessel) {
      const erwaehnungen = this.mentions.get(s);
      if (erwaehnungen) {
        const uebrig = erwaehnungen.filter((e) => e.quellpfad !== pfad);
        if (uebrig.length) this.mentions.set(s, uebrig);
        else this.mentions.delete(s);
      }
      const notizen = this.notes.get(s);
      if (notizen) {
        const uebrig = notizen.filter((n) => n.quellpfad !== pfad);
        if (uebrig.length) this.notes.set(s, uebrig);
        else this.notes.delete(s);
      }
    }
    this.dateiSchluessel.delete(pfad);
  }

  private async indiziere(datei: TFile): Promise<void> {
    await this.indiziereIn(datei, this.mentions, this.notes, this.dateiSchluessel);
  }

  /**
   * Trägt eine Datei in die angegebenen Ablagen ein.
   *
   * Die Ablagen kommen von aussen, damit `buildAll` in eigene Maps sammeln
   * kann, ohne den laufenden Index anzufassen.
   */
  private async indiziereIn(
    datei: TFile,
    mentions: Map<string, MentionHit[]>,
    notes: Map<string, VerseNoteHit[]>,
    dateiSchluessel: Map<string, string[]>,
  ): Promise<void> {
    const einstellungen = this.einstellungen();
    if (isInsideBibleFolder(datei.path, einstellungen.bibleFolder)) return;
    if (isInsideExcludedFolder(datei.path, einstellungen.excludedFolders)) return;

    const schluessel: string[] = [];

    // Eigene Versnotiz? Erkennbar am Frontmatter-Feld `verse`.
    const notizSchluessel = this.versnotizSchluessel(datei);
    if (notizSchluessel) {
      const kopfdaten = this.app.metadataCache.getFileCache(datei)?.frontmatter;
      const eintrag: VerseNoteHit = { file: datei, quellpfad: datei.path };
      const markierung = kopfdaten?.highlight;
      if (typeof markierung === "string" && markierung) eintrag.highlight = markierung;

      const liste = notes.get(notizSchluessel) ?? [];
      liste.push(eintrag);
      notes.set(notizSchluessel, liste);
      schluessel.push(notizSchluessel);
    }

    // Erwähnungen im Fliesstext und in Wiki-Links.
    const inhalt = await this.app.vault.cachedRead(datei);
    // Fundstellen im Frontmatter werden übergangen: der Studienbereich zeigt
    // den Absatz um die Stelle herum, und das Frontmatter zeigt er nicht.
    for (const erwaehnung of findMentions(inhalt, { skipFrontmatter: true })) {
      const auszug = extractSnippet(inhalt, erwaehnung.offset, erwaehnung.matchText.length);
      for (const s of mentionKeys(erwaehnung)) {
        // Die Versnotiz selbst soll nicht auch als Erwähnung auftauchen.
        if (s === notizSchluessel) continue;
        const liste = mentions.get(s) ?? [];
        liste.push({ file: datei, quellpfad: datei.path, mention: erwaehnung, snippet: auszug });
        mentions.set(s, liste);
        schluessel.push(s);
      }
    }

    if (schluessel.length) dateiSchluessel.set(datei.path, schluessel);
  }

  /** Liest aus dem Frontmatter, auf welchen Vers eine Notiz sich bezieht. */
  private versnotizSchluessel(datei: TFile): string | null {
    const ordner = normalizePath(this.einstellungen().studyNotesFolder);
    if (!normalizePath(datei.path).startsWith(`${ordner}/`)) return null;

    const kopfdaten = this.app.metadataCache.getFileCache(datei)?.frontmatter;
    const feld = kopfdaten?.verse;

    if (typeof feld === "string") {
      // Das Feld enthält einen Wiki-Link: [[1. Mose 49#14|1Mo 49:14]]
      const ziel = /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/.exec(feld)?.[1] ?? feld;
      const stelle = parseReference(ziel);
      if (stelle?.startVerse != null) {
        return verseKey(stelle.book, stelle.chapter, stelle.startVerse);
      }
    }

    // Kein oder unbrauchbares Frontmatter: der Dateiname trägt die Stelle
    // ebenfalls. Das rettet von Hand angelegte Notizen und solche aus einem
    // Vorgänger-Plugin, statt sie als blosse Erwähnung abzutun.
    const ausName = parseNoteFileName(datei.basename);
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
