import type { LanguageCode } from "./languageService";
import { LANGUAGES, DEFAULT_LANGUAGE } from "./languageService";
import { DEFAULT_BIBLE_FOLDER } from "./pathResolver";
import { clampStudyWidth, STUDY_WIDTH_DEFAULT } from "./studyWidth";

/**
 * The plugin's settings.
 *
 * Merging with stored values lives here and not in the settings tab so that it
 * stays testable: after an update an older configuration must neither lose
 * fields nor pass nonsense through.
 */

export type OpenLocation = "right" | "tab" | "left";

/**
 * Lite mode: skips vault-wide verse indexing to save battery, memory and CPU.
 * "auto" activates on the phone only: a tablet keeps the full reader, like a desktop.
 */
export type LiteModeSetting = "auto" | "on" | "off";

/** Whether Lite Mode is active on this device. */
export function isLiteMode(settings: Pick<BibleStudySettings, "liteMode">, isPhone: boolean): boolean {
  if (settings.liteMode === "on") return true;
  if (settings.liteMode === "off") return false;
  return isPhone;
}

/**
 * Where the Bible view opens by default. „auto“: the right sidebar on a
 * desktop, the main area on a tablet or phone — there the sidebar is a drawer
 * that covers the note and closes on the next tap.
 */
export type OpenLocationSetting = OpenLocation | "auto";

/** The place an `OpenLocationSetting` stands for on this device. */
export function resolveOpenLocation(setting: OpenLocationSetting, mobile: boolean): OpenLocation {
  if (setting !== "auto") return setting;
  return mobile ? "tab" : "right";
}

export interface BibleStudySettings {
  /** Bible language; drives external links and the translation abbreviation. */
  language: LanguageCode;
  /** Folder holding the chapter files. */
  bibleFolder: string;
  /** File holding the media assignments. */
  mediaIndexPath: string;
  /** Where the Bible view opens by default. */
  defaultOpenLocation: OpenLocationSetting;
  /**
   * Set once „auto“ exists. Before, „right“ was the default every install
   * stored; without this mark a stored „right“ cannot tell a choice from that
   * old default. Settings travel between devices with the vault's sync, so a
   * desktop's „right“ would otherwise put the Bible into the drawer on a tablet.
   */
  openLocationRevised: boolean;
  /**
   * Folders kept out of the mention search.
   *
   * An imported archive can otherwise swamp the study pane — it holds
   * thousands of scripture references that have nothing to do with current
   * study.
   */
  excludedFolders: string[];
  /**
   * Folders for which the archive overflow hint ("swamped mentions") is not shown.
   */
  ignoredArchiveHintFolders: string[];
  /**
   * Frontmatter properties whose values hold scripture references that count
   * as mentions — `tagestext: Joh 3:16` (E7). Empty by default: the
   * frontmatter is otherwise skipped.
   */
  referenceProperties: string[];
  /**
   * Opens clicked scripture references in the Bible view that is already open
   * (e.g. in the sidebar) instead of opening a new note tab.
   */
  openLinksInBibleView: boolean;
  /**
   * Width of the embedded study pane in pixels — set by dragging its edge.
   *
   * Only the pane beside the text uses it. In the narrow layout the two are
   * tabs.
   */
  studyPaneWidth: number;
  /**
   * The reader has used a single-key shortcut. The shortcut cues under each
   * chapter exist to teach them and are hidden from then on.
   */
  shortcutsLearned: boolean;
  /** „Erwähnungen im Vault“ folded away, from verse to verse. */
  mentionsCollapsed: boolean;
  /** „Medien zum Vers“ folded away, from verse to verse. */
  mediaCollapsed: boolean;
  /**
   * Lite mode: skips vault-wide verse indexing to save battery, memory and CPU.
   * Auto enables on mobile devices.
   */
  liteMode: LiteModeSetting;
}

export const DEFAULT_SETTINGS: BibleStudySettings = {
  language: DEFAULT_LANGUAGE,
  bibleFolder: DEFAULT_BIBLE_FOLDER,
  // Outside the Bible folder: swapping that folder for a new edition must not take the media along (E6).
  mediaIndexPath: "_System/Medien/medien-index.md",
  defaultOpenLocation: "auto",
  openLocationRevised: true,
  excludedFolders: [],
  ignoredArchiveHintFolders: [],
  referenceProperties: [],
  openLinksInBibleView: true,
  studyPaneWidth: STUDY_WIDTH_DEFAULT,
  shortcutsLearned: false,
  mentionsCollapsed: false,
  mediaCollapsed: false,
  liteMode: "auto",
};

const OPEN_LOCATIONS: OpenLocationSetting[] = ["auto", "right", "tab", "left"];
const LITE_MODES: LiteModeSetting[] = ["auto", "on", "off"];

/**
 * Strips leading and trailing slashes and whitespace.
 *
 * Exported because the settings tab needs the same rule. It used to write the
 * value into the settings raw and leave the cleanup to the next start: a
 * pasted „/_System/Bibel" made every chapter path unusable until then, and
 * `isInsideBibleFolder` fell over with it, so all 1251 chapter files ran
 * through the mention search. Restarting Obsidian repaired it silently — which
 * made the bug even harder to pin down.
 */
function sanitizeRelativePath(raw: string): string {
  const segments = raw
    .normalize("NFC")
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
    .split("/");
  if (segments.some((segment) => segment === "..")) return "";
  return segments.filter((segment) => segment !== "" && segment !== ".").join("/");
}

export function normalizeFolder(value: unknown, replacement: string): string {
  if (typeof value !== "string") return replacement;
  const clean = sanitizeRelativePath(value);
  return clean === "" ? replacement : clean;
}

/**
 * Cleans a list of folders, as typed or as loaded.
 *
 * Keeps the text entries, strips each one like `normalizeFolder`, drops what
 * is left empty (a blank line, a lone slash, traversal), and removes repeats.
 * One rule for both routes: the settings tab used to trim only, so `/Archiv`
 * and `Archiv` could both be stored until the next start caught up.
 * `isInsideExcludedFolder` still cleans each entry itself, as it is called with
 * values from anywhere.
 */
export function cleanFolderList(entries: readonly unknown[]): string[] {
  const cleaned = entries
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => normalizeFolder(entry, ""))
    .filter((entry) => entry !== "");
  return [...new Set(cleaned)];
}

/** Like `normalizeFolder`, but the extension stays — meant for a file. */
export function normalizeFilePath(value: unknown, replacement: string): string {
  if (typeof value !== "string") return replacement;
  const clean = sanitizeRelativePath(value);
  return clean === "" ? replacement : clean;
}

/**
 * Merges stored values with the defaults.
 *
 * Unknown or unusable values fall back to the default rather than letting the
 * view fail later on an undefined path.
 */
export function mergeSettings(saved: unknown): BibleStudySettings {
  const raw = (saved ?? {}) as Partial<Record<keyof BibleStudySettings, unknown>>;

  const language =
    typeof raw.language === "string" && Object.prototype.hasOwnProperty.call(LANGUAGES, raw.language)
      ? (raw.language as LanguageCode)
      : DEFAULT_SETTINGS.language;

  const stored =
    typeof raw.defaultOpenLocation === "string" &&
    OPEN_LOCATIONS.includes(raw.defaultOpenLocation as OpenLocationSetting)
      ? (raw.defaultOpenLocation as OpenLocationSetting)
      : DEFAULT_SETTINGS.defaultOpenLocation;
  // The old default „right“, stored before „auto“ existed, becomes „auto“ once;
  // on a desktop that changes nothing.
  const location = stored === "right" && raw.openLocationRevised !== true ? "auto" : stored;

  const folderList = Array.isArray(raw.excludedFolders)
    ? cleanFolderList(raw.excludedFolders)
    : [...DEFAULT_SETTINGS.excludedFolders];

  const ignoredArchiveHintFolders = Array.isArray(raw.ignoredArchiveHintFolders)
    ? cleanFolderList(raw.ignoredArchiveHintFolders)
    : [...DEFAULT_SETTINGS.ignoredArchiveHintFolders];

  const liteMode: LiteModeSetting =
    typeof raw.liteMode === "string" && LITE_MODES.includes(raw.liteMode as LiteModeSetting)
      ? (raw.liteMode as LiteModeSetting)
      : DEFAULT_SETTINGS.liteMode;

  return {
    language: language,
    bibleFolder: normalizeFolder(raw.bibleFolder, DEFAULT_SETTINGS.bibleFolder),
    mediaIndexPath: normalizeFilePath(raw.mediaIndexPath, DEFAULT_SETTINGS.mediaIndexPath),
    defaultOpenLocation: location,
    openLocationRevised: true,
    excludedFolders: folderList,
    ignoredArchiveHintFolders,
    referenceProperties: Array.isArray(raw.referenceProperties) ? cleanPropertyList(raw.referenceProperties) : [],
    openLinksInBibleView:
      typeof raw.openLinksInBibleView === "boolean"
        ? raw.openLinksInBibleView
        : DEFAULT_SETTINGS.openLinksInBibleView,
    studyPaneWidth:
      typeof raw.studyPaneWidth === "number"
        ? clampStudyWidth(raw.studyPaneWidth)
        : DEFAULT_SETTINGS.studyPaneWidth,
    shortcutsLearned: raw.shortcutsLearned === true,
    mentionsCollapsed: raw.mentionsCollapsed === true,
    mediaCollapsed: raw.mediaCollapsed === true,
    liteMode: liteMode,
  };
}

/** The settings that name a place in the vault, with what the settings page calls them. */
export const PATH_SETTINGS = {
  bibleFolder: "Ordner der Bibel",
  mediaIndexPath: "Datei der Medien-Zuordnung",
} as const;

type RenamedSettings = Partial<Record<keyof typeof PATH_SETTINGS, string>> & {
  excludedFolders?: string[];
  ignoredArchiveHintFolders?: string[];
};

/**
 * The path settings after a folder or file was renamed in the vault — also a
 * folder above them („_System“ → „System“). Returns only what changed.
 *
 * Obsidian tells a plugin nothing about its settings when the user renames a
 * folder; the setting then named a folder that no longer existed, and the next
 * note recreated the old one beside the renamed.
 */
export function followRename(
  settings: Pick<BibleStudySettings, keyof typeof PATH_SETTINGS> &
    Partial<Pick<BibleStudySettings, "excludedFolders" | "ignoredArchiveHintFolders">>,
  oldPath: string,
  newPath: string,
): RenamedSettings {
  const changed: RenamedSettings = {};
  const from = oldPath.normalize("NFC").replace(/^\/+/, "").replace(/\/+$/, "");
  const to = newPath.normalize("NFC").replace(/^\/+/, "").replace(/\/+$/, "");
  if (!from || from === to) return changed;
  const rewrite = (value: string): string | null => {
    const current = value.normalize("NFC").replace(/^\/+/, "").replace(/\/+$/, "");
    if (current === from) return to;
    if (current.startsWith(`${from}/`)) {
      return to ? to + current.slice(from.length) : current.slice(from.length + 1);
    }
    return null;
  };
  for (const key of Object.keys(PATH_SETTINGS) as (keyof typeof PATH_SETTINGS)[]) {
    const updated = rewrite(settings[key]);
    if (updated !== null) {
      const clean = sanitizeRelativePath(updated);
      if (clean !== "") changed[key] = clean;
    }
  }
  for (const listKey of ["excludedFolders", "ignoredArchiveHintFolders"] as const) {
    const list = settings[listKey];
    if (!Array.isArray(list)) continue;
    let listChanged = false;
    const next = list.map((entry) => {
      const updated = rewrite(entry);
      if (updated !== null) {
        listChanged = true;
        return updated;
      }
      return entry;
    });
    if (listChanged) changed[listKey] = cleanFolderList(next);
  }
  return changed;
}

/** Property names from the settings field: NFC-normalised, trimmed, without empties and repeats. */
export function cleanPropertyList(names: readonly unknown[]): string[] {
  const clean = names
    .filter((name): name is string => typeof name === "string")
    .map((name) => name.normalize("NFC").trim());
  return [...new Set(clean.filter((name) => name !== ""))];
}
