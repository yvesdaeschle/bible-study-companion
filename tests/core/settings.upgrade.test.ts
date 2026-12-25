import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, mergeSettings } from "../../src/core/settings";

/**
 * An update from an older plugin version: retired keys are dropped cleanly,
 * active user choices are kept, and newer settings get their defaults.
 */

const V0_9_1 = {
  language: "de",
  bibleFolder: "Resources/Bibel",
  studyNotesFolder: "Notes/Bibelstudium",
  mediaIndexPath: "Resources/Bibel/Medien/medien-index.md",
  defaultOpenLocation: "right",
  noteTitleMaxLength: 80,
  excludedFolders: ["_Archive/Import", "/Alt/"],
};

const V0_9_63 = {
  ...V0_9_1,
  bibleFolder: "_System/Bibel",
  studyNotesFolder: "_System/Bibelnotizen",
  mediaIndexPath: "_System/Bibel/medien-index.md",
  openLinksInBibleView: false,
  studyDetached: true,
  studyPaneWidth: 410,
  shortcutsLearned: true,
};

const V0_10_0 = {
  ...V0_9_63,
  studyDataFolder: "_System/Archiv",
  studyToolsFolder: " /path/to/tools ",
  studyDisplay: { textHints: false, highlights: true, layout: false, verseNet: false },
  defaultOpenLocation: "tab",
  verseNetCollapsed: true,
  chapterMentionsCollapsed: true,
};

const V0_12_0 = {
  ...V0_10_0,
  mediaIndexPath: "_System/Medien/medien-index.md",
  defaultOpenLocation: "right",
  openLocationRevised: true,
  referenceProperties: ["tagestext"],
};

describe("settings — an update from an older version", () => {
  it("v0.9.1: keeps the user's folders and exclusions; drops retired verse-note settings", () => {
    const s = mergeSettings(V0_9_1);
    expect(s.bibleFolder).toBe("Resources/Bibel");
    expect(s.mediaIndexPath).toBe("Resources/Bibel/Medien/medien-index.md");
    expect(s.excludedFolders).toEqual(["_Archive/Import", "Alt"]);
    expect(s.defaultOpenLocation).toBe("auto");
    expect(s.referenceProperties).toEqual([]);
  });

  it("v0.9.63: keeps width, link interception and learned shortcuts; drops detached flag", () => {
    const s = mergeSettings(V0_9_63);
    expect(s.openLinksInBibleView).toBe(false);
    expect(s.studyPaneWidth).toBe(410);
    expect(s.shortcutsLearned).toBe(true);
    expect(s.mediaIndexPath).toBe("_System/Bibel/medien-index.md");
  });

  it("v0.10.0: drops retired legacy study, verse net and chapter mentions keys", () => {
    const s = mergeSettings(V0_10_0);
    expect(s.defaultOpenLocation).toBe("tab");
    expect(s.mentionsCollapsed).toBe(false);
    expect(s.mediaCollapsed).toBe(false);
  });

  it("0.12.0: a revised „right“ stays right; the properties stay", () => {
    const s = mergeSettings(V0_12_0);
    expect(s.defaultOpenLocation).toBe("right");
    expect(s.referenceProperties).toEqual(["tagestext"]);
    expect(s.mediaIndexPath).toBe("_System/Medien/medien-index.md");
  });

  it("writes back every current key and none of the gone ones", () => {
    for (const old of [V0_9_1, V0_9_63, V0_10_0, V0_12_0]) {
      const s = mergeSettings(old);
      expect(Object.keys(s).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
      expect(JSON.stringify(s)).not.toMatch(
        /studyDisplay|layout|textHints|highlights|studyDataFolder|studyToolsFolder|publicationApp|verseNet|chapterMentionsCollapsed|studyDetached|studyNotesFolder|noteTitleMaxLength/,
      );
    }
  });
});
