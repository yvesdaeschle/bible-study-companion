import type { LanguageCode } from "./languageService";
import { LANGUAGES, DEFAULT_LANGUAGE } from "./languageService";
import { DEFAULT_BIBLE_FOLDER } from "./pathResolver";

/**
 * The plugin's settings.
 *
 * Merging with stored values lives here and not in the settings tab so that it
 * stays testable: after an update an older configuration must neither lose
 * fields nor pass nonsense through.
 */

export type OpenLocation = "right" | "tab" | "left";

export interface BibleStudySettings {
  /** Bible language; drives external links and the translation abbreviation. */
  language: LanguageCode;
  /** Folder holding the chapter files. */
  bibleFolder: string;
  /** Where verse notes are kept. */
  studyNotesFolder: string;
  /** File holding the media assignments. */
  mediaIndexPath: string;
  /** Where the Bible view opens by default. */
  defaultOpenLocation: OpenLocation;
  /** Maximum length of a verse note's title part, excluding the reference prefix. */
  noteTitleMaxLength: number;
  /**
   * Folders kept out of the mention search.
   *
   * An imported archive can otherwise swamp the study pane — it holds
   * thousands of scripture references that have nothing to do with current
   * study.
   */
  excludedFolders: string[];
  /**
   * Opens clicked scripture references in the Bible view that is already open
   * (e.g. in the sidebar) instead of opening a new note tab.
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
 * Strips leading and trailing slashes and whitespace.
 *
 * Exported because the settings tab needs the same rule. It used to write the
 * value into the settings raw and leave the cleanup to the next start: a
 * pasted „/Resources/Bibel" made every chapter path unusable until then, and
 * `isInsideBibleFolder` fell over with it, so all 1251 chapter files ran
 * through the mention search. Restarting Obsidian repaired it silently — which
 * made the bug even harder to pin down.
 */
export function normalizeFolder(value: unknown, ersatz: string): string {
  if (typeof value !== "string") return ersatz;
  const clean = value.trim().replace(/^\/+/, "").replace(/\/+$/, "");
  return clean === "" ? ersatz : clean;
}

/** Like `normalizeFolder`, but the extension stays — meant for a file. */
export function bereinigePfad(value: unknown, ersatz: string): string {
  if (typeof value !== "string") return ersatz;
  const clean = value.trim().replace(/^\/+/, "");
  return clean === "" ? ersatz : clean;
}

/**
 * Merges stored values with the defaults.
 *
 * Unknown or unusable values fall back to the default rather than letting the
 * view fail later on an undefined path.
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

  const folderList = Array.isArray(raw.excludedFolders)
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
    excludedFolders: folderList,
    openLinksInBibleView:
      typeof raw.openLinksInBibleView === "boolean"
        ? raw.openLinksInBibleView
        : DEFAULT_SETTINGS.openLinksInBibleView,
  };
}
