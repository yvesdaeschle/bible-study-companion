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
   * Ordner, die from der Erwähnungssuche ausgenommen bleiben.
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
 * Wert before raw in die Einstellungen und liess erst den nächsten Start
 * bereinigen: ein hineinkopiertes „/Resources/Bibel" machte to dahin jeden
 * Kapitelpfad unbrauchbar, und `isInsideBibleFolder` fiel gleich mit um, sodass
 * die 1251 Kapiteldateien durch die Erwähnungssuche liefen. Ein Neustart from
 * Obsidian reparierte es lautlos — und machte den Fehler dadurch noch schwerer
 * zu greifen.
 */
export function normalizeFolder(value: unknown, ersatz: string): string {
  if (typeof value !== "string") return ersatz;
  const clean = value.trim().replace(/^\/+/, "").replace(/\/+$/, "");
  return clean === "" ? ersatz : clean;
}

/** Wie `normalizeFolder`, aber die Endung bleibt — gedacht für eine Datei. */
export function bereinigePfad(value: unknown, ersatz: string): string {
  if (typeof value !== "string") return ersatz;
  const clean = value.trim().replace(/^\/+/, "");
  return clean === "" ? ersatz : clean;
}

/**
 * Führt gespeicherte Werte mit den Vorgaben zusammen.
 *
 * Unbekannte oder unbrauchbare Werte fallen auf die Vorgabe zurück, statt
 * die Ansicht später mit einem undefinierten Pfad scheitern zu lassen.
 */
export function mergeSettings(gespeichert: unknown): BibleStudySettings {
  const raw = (gespeichert ?? {}) as Partial<Record<keyof BibleStudySettings, unknown>>;

  const language =
    typeof raw.language === "string" && raw.language in LANGUAGES
      ? (raw.language as LanguageCode)
      : DEFAULT_SETTINGS.language;

  const ort =
    typeof raw.defaultOpenLocation === "string" &&
    OPEN_LOCATIONS.includes(raw.defaultOpenLocation as OpenLocation)
      ? (raw.defaultOpenLocation as OpenLocation)
      : DEFAULT_SETTINGS.defaultOpenLocation;

  const len =
    typeof raw.noteTitleMaxLength === "number" &&
    Number.isFinite(raw.noteTitleMaxLength) &&
    raw.noteTitleMaxLength >= 10 &&
    raw.noteTitleMaxLength <= 200
      ? Math.floor(raw.noteTitleMaxLength)
      : DEFAULT_SETTINGS.noteTitleMaxLength;

  const ordnerListe = Array.isArray(raw.excludedFolders)
    ? raw.excludedFolders
        .filter((e): e is string => typeof e === "string")
        .map((e) => e.trim().replace(/^\/+/, "").replace(/\/+$/, ""))
        .filter((e) => e !== "")
    : DEFAULT_SETTINGS.excludedFolders;

  return {
    language: language,
    bibleFolder: normalizeFolder(raw.bibleFolder, DEFAULT_SETTINGS.bibleFolder),
    studyNotesFolder: normalizeFolder(raw.studyNotesFolder, DEFAULT_SETTINGS.studyNotesFolder),
    mediaIndexPath: bereinigePfad(raw.mediaIndexPath, DEFAULT_SETTINGS.mediaIndexPath),
    defaultOpenLocation: ort,
    noteTitleMaxLength: len,
    excludedFolders: ordnerListe,
    openLinksInBibleView:
      typeof raw.openLinksInBibleView === "boolean"
        ? raw.openLinksInBibleView
        : DEFAULT_SETTINGS.openLinksInBibleView,
  };
}
