import { describe, it, expect } from "vitest";
import {
  mergeSettings,
  DEFAULT_SETTINGS,
  normalizeFolder,
  normalizeFilePath,
  cleanFolderList,
  isLiteMode,
} from "../../src/core/settings";
import { chapterPath, isInsideBibleFolder } from "../../src/core/pathResolver";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";

describe("default values", () => {
  it("match the agreed paths", () => {
    expect(DEFAULT_SETTINGS.bibleFolder).toBe("_System/Bibel");
    expect(DEFAULT_SETTINGS.mediaIndexPath, "outside the Bible folder (E6)").toBe("_System/Medien/medien-index.md");
    expect(DEFAULT_SETTINGS.language).toBe("de");
    expect(DEFAULT_SETTINGS.defaultOpenLocation).toBe("auto");
    expect(DEFAULT_SETTINGS.openLinksInBibleView).toBe(true);
    expect(DEFAULT_SETTINGS.liteMode).toBe("auto");
  });
});

describe("mergeSettings", () => {
  it("returns the defaults when configuration is missing", () => {
    expect(mergeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it("adopts valid values", () => {
    const result = mergeSettings({
      language: "en",
      bibleFolder: "Bibel",
      mediaIndexPath: "Medien/index.md",
      defaultOpenLocation: "tab",
    });
    expect(result.language).toBe("en");
    expect(result.bibleFolder).toBe("Bibel");
    expect(result.defaultOpenLocation).toBe("tab");
  });

  it("fills in fields missing from an older configuration", () => {
    // After an update an old configuration must leave no gap.
    const previous = { bibleFolder: "Bibel" };
    const result = mergeSettings(previous);
    expect(result.bibleFolder).toBe("Bibel");
    expect(Object.keys(result).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
  });

  it("discards an unknown language", () => {
    expect(mergeSettings({ language: "kl" }).language).toBe("de");
    expect(mergeSettings({ language: 42 }).language).toBe("de");
  });

  it("discards an unknown opening location", () => {
    expect(mergeSettings({ defaultOpenLocation: "oben" }).defaultOpenLocation).toBe("auto");
  });

  it("clears slashes and whitespace out of folder settings", () => {
    expect(mergeSettings({ bibleFolder: "  /_System/Bibel/  " }).bibleFolder).toBe(
      "_System/Bibel",
    );
  });

  it("keeps the extension on the media file", () => {
    expect(mergeSettings({ mediaIndexPath: "/Medien/index.md" }).mediaIndexPath).toBe(
      "Medien/index.md",
    );
  });

  it("falls back to the default for empty strings", () => {
    expect(mergeSettings({ bibleFolder: "" }).bibleFolder).toBe(DEFAULT_SETTINGS.bibleFolder);
    expect(mergeSettings({ bibleFolder: "   " }).bibleFolder).toBe(DEFAULT_SETTINGS.bibleFolder);
    expect(mergeSettings({ bibleFolder: "///" }).bibleFolder).toBe(DEFAULT_SETTINGS.bibleFolder);
  });

  it("survives entirely nonsensical input", () => {
    expect(mergeSettings("kaputt")).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings(123)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings({ bibleFolder: { tief: true } })).toEqual(DEFAULT_SETTINGS);
  });

  it("drops the colour categories a configuration from before still carries", () => {
    const result = mergeSettings({ highlightCategories: { gelb: "Kernthema" } });
    expect(result).not.toHaveProperty("highlightCategories");
  });

  it("does not modify the defaults", () => {
    const before = JSON.stringify(DEFAULT_SETTINGS);
    mergeSettings({ bibleFolder: "Anders" });
    expect(JSON.stringify(DEFAULT_SETTINGS)).toBe(before);
  });
});

describe("studyPaneWidth", () => {
  it("starts at the width the pane always had", () => {
    expect(DEFAULT_SETTINGS.studyPaneWidth).toBe(330);
  });

  it("fills in for a configuration from before the handle", () => {
    expect(mergeSettings({ studyDetached: true }).studyPaneWidth).toBe(330);
  });

  it("keeps a dragged width", () => {
    expect(mergeSettings({ studyPaneWidth: 480 }).studyPaneWidth).toBe(480);
  });

  it("brings a stored width back within the limits", () => {
    expect(mergeSettings({ studyPaneWidth: 10 }).studyPaneWidth).toBe(240);
    expect(mergeSettings({ studyPaneWidth: 99999 }).studyPaneWidth).toBe(720);
  });

  it("discards nonsense", () => {
    expect(mergeSettings({ studyPaneWidth: "breit" }).studyPaneWidth).toBe(330);
    expect(mergeSettings({ studyPaneWidth: NaN }).studyPaneWidth).toBe(330);
  });
});

describe("excludedFolders", () => {
  it("is empty by default", () => {
    expect(mergeSettings(undefined).excludedFolders).toEqual([]);
  });

  it("yields an empty list when missing from an older configuration", () => {
    expect(mergeSettings({ bibleFolder: "X" }).excludedFolders).toEqual([]);
  });

  it("cleans up whitespace and slashes", () => {
    expect(mergeSettings({ excludedFolders: ["  /_Archive/ ", "Vorlagen"] }).excludedFolders).toEqual([
      "_Archive",
      "Vorlagen",
    ]);
  });

  it("throws empty lines away", () => {
    expect(mergeSettings({ excludedFolders: ["", "   ", "Notes"] }).excludedFolders).toEqual(["Notes"]);
  });

  it("ignores nonsense instead of passing it through", () => {
    expect(mergeSettings({ excludedFolders: "kein Array" }).excludedFolders).toEqual([]);
    expect(mergeSettings({ excludedFolders: [1, null, "Notes"] }).excludedFolders).toEqual(["Notes"]);
  });
});

/*
 * The same rule for the input field.
 *
 * The settings tab's path field wrote `value` raw into the settings and left
 * the cleanup to the next start. Until then the view worked with whatever
 * stood there: a pasted „/_System/Bibel" or a trailing space made every
 * chapter path unusable, `isInsideBibleFolder` fell over with it — and
 * restarting Obsidian repaired it silently.
 */
describe("normalizeFolder and normalizeFilePath — the rule the field uses too", () => {
  it("removes a leading slash", () => {
    expect(normalizeFolder("/_System/Bibel", "V")).toBe("_System/Bibel");
  });

  it("removes whitespace at both ends", () => {
    expect(normalizeFolder("  _System/Bibel  ", "V")).toBe("_System/Bibel");
  });

  it("removes a trailing slash", () => {
    expect(normalizeFolder("_System/Bibel/", "V")).toBe("_System/Bibel");
  });

  it("falls back to the default for empty input", () => {
    expect(normalizeFolder("   ", "_System/Bibel")).toBe("_System/Bibel");
    expect(normalizeFolder("///", "_System/Bibel")).toBe("_System/Bibel");
  });

  it("leaves the extension on a file", () => {
    expect(normalizeFilePath("/_System/Bibel/medien-index.md", "V")).toBe(
      "_System/Bibel/medien-index.md",
    );
  });

  it("yields a usable chapter path for every cleaned value", () => {
    for (const raw of ["/_System/Bibel", " _System/Bibel", "_System/Bibel "]) {
      const clean = normalizeFolder(raw, DEFAULT_SETTINGS.bibleFolder);
      expect(chapterPath(BIBLE_BOOKS[0], 49, clean), raw).toBe(
        "_System/Bibel/01 1. Mose/1. Mose 49.md",
      );
      expect(
        isInsideBibleFolder("_System/Bibel/01 1. Mose/1. Mose 49.md", clean),
        raw,
      ).toBe(true);
    }
  });
});


describe("cleanFolderList", () => {
  it("strips whitespace and leading and trailing slashes from every entry", () => {
    expect(cleanFolderList(["/Archiv/", " Vorlagen ", "  //Ordner/Unter/  "])).toEqual([
      "Archiv",
      "Vorlagen",
      "Ordner/Unter",
    ]);
  });

  it("drops empty entries, entries that are only slashes and entries that are not text", () => {
    expect(cleanFolderList(["", "   ", "/", "//", 5, null, undefined, "Notes"])).toEqual(["Notes"]);
  });

  it("keeps the order it was given", () => {
    expect(cleanFolderList(["b", "a", "c"])).toEqual(["b", "a", "c"]);
  });

  it("is what mergeSettings applies to the stored list", () => {
    const stored = ["  /_Archive/ ", "", "Vorlagen", 3];
    expect(mergeSettings({ excludedFolders: stored }).excludedFolders).toEqual(cleanFolderList(stored));
  });
});

describe("shortcutsLearned", () => {
  it("is off by default and only an explicit true turns it on", () => {
    expect(DEFAULT_SETTINGS.shortcutsLearned).toBe(false);
    expect(mergeSettings({}).shortcutsLearned).toBe(false);
    expect(mergeSettings({ shortcutsLearned: "yes" as unknown as boolean }).shortcutsLearned).toBe(false);
    expect(mergeSettings({ shortcutsLearned: true }).shortcutsLearned).toBe(true);
  });
});

describe("default open location — „auto“", () => {
  it("opens in the right sidebar on a desktop and in the main area on a tablet or phone", async () => {
    const { resolveOpenLocation } = await import("../../src/core/settings");
    expect(resolveOpenLocation("auto", false)).toBe("right");
    expect(resolveOpenLocation("auto", true)).toBe("tab");
    expect(resolveOpenLocation("left", true)).toBe("left");
  });

  it("turns the old stored default „right“ into „auto“ once, and keeps a „right“ chosen since", async () => {
    const { mergeSettings } = await import("../../src/core/settings");
    expect(mergeSettings({ defaultOpenLocation: "right" }).defaultOpenLocation).toBe("auto");
    expect(mergeSettings({ defaultOpenLocation: "right", openLocationRevised: true }).defaultOpenLocation).toBe("right");
    expect(mergeSettings({ defaultOpenLocation: "tab" }).defaultOpenLocation).toBe("tab");
    expect(mergeSettings(undefined).defaultOpenLocation).toBe("auto");
  });
});

describe("followRename — path settings follow a renamed folder", () => {
  it("follows the folder itself and any folder above it, and nothing else", async () => {
    const { followRename, DEFAULT_SETTINGS } = await import("../../src/core/settings");
    const s = { ...DEFAULT_SETTINGS };
    expect(followRename(s, "_System", "System")).toEqual({
      bibleFolder: "System/Bibel",
      mediaIndexPath: "System/Medien/medien-index.md",
    });
    expect(followRename(s, "_System/Bib", "_System/X")).toEqual({});
    expect(followRename(s, "Notes/Andere.md", "Notes/Neu.md")).toEqual({});
  });
});

describe("referenceProperties (E7)", () => {
  it("is empty by default and keeps a clean list of names", async () => {
    const { mergeSettings, DEFAULT_SETTINGS } = await import("../../src/core/settings");
    expect(DEFAULT_SETTINGS.referenceProperties).toEqual([]);
    expect(mergeSettings({ referenceProperties: [" tagestext ", "", "thema", "tagestext", 3] }).referenceProperties).toEqual([
      "tagestext",
      "thema",
    ]);
    expect(mergeSettings({ referenceProperties: "tagestext" }).referenceProperties).toEqual([]);
  });
});

describe("liteMode and isLiteMode", () => {
  it("defaults to auto", () => {
    expect(mergeSettings({}).liteMode).toBe("auto");
    expect(mergeSettings(undefined).liteMode).toBe("auto");
  });

  it("accepts valid liteMode values", () => {
    expect(mergeSettings({ liteMode: "on" }).liteMode).toBe("on");
    expect(mergeSettings({ liteMode: "off" }).liteMode).toBe("off");
    expect(mergeSettings({ liteMode: "auto" }).liteMode).toBe("auto");
  });

  it("discards invalid liteMode values", () => {
    expect(mergeSettings({ liteMode: "invalid" as never }).liteMode).toBe("auto");
    expect(mergeSettings({ liteMode: 123 as never }).liteMode).toBe("auto");
    expect(mergeSettings({ liteMode: null as never }).liteMode).toBe("auto");
  });

  it("evaluates isLiteMode correctly for auto", () => {
    const settings = mergeSettings({ liteMode: "auto" });
    expect(isLiteMode(settings, true)).toBe(true);
    expect(isLiteMode(settings, false)).toBe(false);
  });

  it("evaluates isLiteMode correctly for on", () => {
    const settings = mergeSettings({ liteMode: "on" });
    expect(isLiteMode(settings, true)).toBe(true);
    expect(isLiteMode(settings, false)).toBe(true);
  });

  it("evaluates isLiteMode correctly for off", () => {
    const settings = mergeSettings({ liteMode: "off" });
    expect(isLiteMode(settings, true)).toBe(false);
    expect(isLiteMode(settings, false)).toBe(false);
  });
});
