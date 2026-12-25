/**
 * The words the interface uses for its own parts.
 *
 * Written once. The views, the commands, the notices and the settings read them
 * from here, so a part of the plugin cannot pick up a second name (the study pane
 * once had four). Names of Bible books and of what the user's notes contain are
 * not here; these are only the plugin's own.
 */

export const VIEW_NAMES = {
  /** The chapter text. */
  reader: "Bibel",
  /** What the vault holds for the selected verse. */
  study: "Persönliches Studium",
  /** The Bible references of the active note. */
  refs: "Bibelstellen in Notiz",
} as const;

/** The captions of the study sections, by what they hold. */
export const SECTION_NAMES = {
  media: "Medien zum Vers",
  mentions: "Erwähnungen im Vault",
} as const;

/**
 * Labels of the two tabs the Bible view shows when it is too narrow for text and
 * study side by side. "Studium" is the one deliberate short form of a view name:
 * the full one does not fit half of a 300 px column.
 */
export const TAB_LABELS = {
  text: "Text",
  study: "Studium",
} as const;

/** The study tab's label: "Vers 14" once a verse is active, so the tab says what is behind it. */
export function studyTabLabel(activeVerse: number | null): string {
  return activeVerse === null ? TAB_LABELS.study : `Vers ${activeVerse}`;
}

/**
 * The label of a verse's marker in the reader's margin.
 */
export function studyBadgeLabel(mentions: number): string {
  return `${mentions} ${mentions === 1 ? "Erwähnung" : "Erwähnungen"} anzeigen`;
}

/**
 * The commands meant for users, by id.
 *
 * The ids are stored outside the plugin — a hotkey in Obsidian's settings names
 * one — so they never change; only the names on the right may.
 */
export const COMMAND_NAMES = {
  "open-bible": "Bibel öffnen",
  "open-study": "Persönliches Studium öffnen",
  "open-bible-refs-sidebar": "Bibelstellen in Notiz anzeigen",
  "quick-insert": "Bibelstelle suchen / einfügen",
  "open-bible-at-selection": "Markierte Bibelstelle in der Bibel öffnen",
  "add-pipes-active-note": "Bibelstellen-Links mit Kurznamen versehen (aktive Notiz)",
  "add-pipes-vault": "Bibelstellen-Links mit Kurznamen versehen (ganzer Vault)",
  "convert-mentions-active-note": "Bibelstellen in Wiki-Links umwandeln (aktive Notiz)",
  "convert-mentions-vault": "Bibelstellen in Wiki-Links umwandeln (ganzer Vault)",
} as const;
