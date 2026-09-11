import type { LanguageCode } from "./languageService";
import { LANGUAGES, DEFAULT_LANGUAGE } from "./languageService";
import { DEFAULT_BIBLE_FOLDER } from "./pathResolver";

/**
 * Einstellungen des Plugins.
 *
 * Das Zusammenführen mit gespeicherten Werten liegt hier und nicht im
 * Einstellungs-Tab, damit es prüfbar bleibt: Eine ältere Konfiguration darf
 * nach einem Update weder Felder verlieren noch Unsinn durchreichen.
 */

export type OpenLocation = "right" | "tab" | "left";

export interface BibleStudySettings {
  /** Bibelsprache; steuert externe Links und Übersetzungskürzel. */
  language: LanguageCode;
  /** Ordner mit den Kapiteldateien. */
  bibleFolder: string;
  /** Ablage für Versnotizen. */
  studyNotesFolder: string;
  /** Datei mit der Medienzuordnung. */
  mediaIndexPath: string;
  /** Wo die Bibel-Ansicht standardmässig aufgeht. */
  defaultOpenLocation: OpenLocation;
  /** Höchstlänge des Titelteils einer Versnotiz, ohne Bibelstellen-Präfix. */
  noteTitleMaxLength: number;
  /**
   * Ordner, die von der Erwähnungssuche ausgenommen bleiben.
   *
   * Ein importiertes Archiv kann den Studienbereich sonst überdecken — dort
   * stehen tausende Bibelstellen, die mit dem laufenden Studium nichts zu tun
   * haben.
   */
  excludedFolders: string[];
  /**
   * Öffnet angeklickte Bibelstellen in der geöffneten Bibel-Ansicht (z. B.
   * in der Seitenleiste), statt ein neues Notiz-Tab zu öffnen.
   */
  openLinksInBibleView: boolean;
}

export const DEFAULT_SETTINGS: BibleStudySettings = {
  language: DEFAULT_LANGUAGE,
  bibleFolder: DEFAULT_BIBLE_FOLDER,
  studyNotesFolder: "Notes/Bibelstudium",
  mediaIndexPath: "Resources/Bibel/Medien/medien-index.md",
  defaultOpenLocation: "right",
  noteTitleMaxLength: 60,
  excludedFolders: [],
  openLinksInBibleView: true,
};

const OPEN_LOCATIONS: OpenLocation[] = ["right", "tab", "left"];

/**
 * Entfernt führende und abschliessende Schrägstriche und Leerraum.
 *
 * Exportiert, weil der Einstellungs-Tab dieselbe Regel braucht. Er schrieb den
 * Wert vorher roh in die Einstellungen und liess erst den nächsten Start
 * bereinigen: ein hineinkopiertes „/Resources/Bibel" machte bis dahin jeden
 * Kapitelpfad unbrauchbar, und `isInsideBibleFolder` fiel gleich mit um, sodass
 * die 1251 Kapiteldateien durch die Erwähnungssuche liefen. Ein Neustart von
 * Obsidian reparierte es lautlos — und machte den Fehler dadurch noch schwerer
 * zu greifen.
 */
export function bereinigeOrdner(wert: unknown, ersatz: string): string {
  if (typeof wert !== "string") return ersatz;
  const sauber = wert.trim().replace(/^\/+/, "").replace(/\/+$/, "");
  return sauber === "" ? ersatz : sauber;
}

/** Wie `bereinigeOrdner`, aber die Endung bleibt — gedacht für eine Datei. */
export function bereinigePfad(wert: unknown, ersatz: string): string {
  if (typeof wert !== "string") return ersatz;
  const sauber = wert.trim().replace(/^\/+/, "");
  return sauber === "" ? ersatz : sauber;
}

/**
 * Führt gespeicherte Werte mit den Vorgaben zusammen.
 *
 * Unbekannte oder unbrauchbare Werte fallen auf die Vorgabe zurück, statt
 * die Ansicht später mit einem undefinierten Pfad scheitern zu lassen.
 */
export function mergeSettings(gespeichert: unknown): BibleStudySettings {
  const roh = (gespeichert ?? {}) as Partial<Record<keyof BibleStudySettings, unknown>>;

  const sprache =
    typeof roh.language === "string" && roh.language in LANGUAGES
      ? (roh.language as LanguageCode)
      : DEFAULT_SETTINGS.language;

  const ort =
    typeof roh.defaultOpenLocation === "string" &&
    OPEN_LOCATIONS.includes(roh.defaultOpenLocation as OpenLocation)
      ? (roh.defaultOpenLocation as OpenLocation)
      : DEFAULT_SETTINGS.defaultOpenLocation;

  const laenge =
    typeof roh.noteTitleMaxLength === "number" &&
    Number.isFinite(roh.noteTitleMaxLength) &&
    roh.noteTitleMaxLength >= 10 &&
    roh.noteTitleMaxLength <= 200
      ? Math.floor(roh.noteTitleMaxLength)
      : DEFAULT_SETTINGS.noteTitleMaxLength;

  const ordnerListe = Array.isArray(roh.excludedFolders)
    ? roh.excludedFolders
        .filter((e): e is string => typeof e === "string")
        .map((e) => e.trim().replace(/^\/+/, "").replace(/\/+$/, ""))
        .filter((e) => e !== "")
    : DEFAULT_SETTINGS.excludedFolders;

  return {
    language: sprache,
    bibleFolder: bereinigeOrdner(roh.bibleFolder, DEFAULT_SETTINGS.bibleFolder),
    studyNotesFolder: bereinigeOrdner(roh.studyNotesFolder, DEFAULT_SETTINGS.studyNotesFolder),
    mediaIndexPath: bereinigePfad(roh.mediaIndexPath, DEFAULT_SETTINGS.mediaIndexPath),
    defaultOpenLocation: ort,
    noteTitleMaxLength: laenge,
    excludedFolders: ordnerListe,
    openLinksInBibleView:
      typeof roh.openLinksInBibleView === "boolean"
        ? roh.openLinksInBibleView
        : DEFAULT_SETTINGS.openLinksInBibleView,
  };
}
