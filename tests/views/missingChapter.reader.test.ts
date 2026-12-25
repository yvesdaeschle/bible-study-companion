import { describe, it, expect, vi } from "vitest";
import { BibleReaderView } from "../../src/views/BibleReaderView";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import { mergeSettings } from "../../src/core/settings";
import { El } from "../__tests__/support/fakedom";
import { TFile, TFolder } from "obsidian";

/**
 * A chapter that cannot be shown: no Bible folder at all (an empty vault), a
 * folder without that chapter, a file that exists but cannot be read, and a
 * file without verses.
 */

const MOSE = BIBLE_BOOKS[0];
const FOLDER = "_System/Bibel";
const CHAPTER = `${FOLDER}/01 1. Mose/1. Mose 1.md`;

function harness(opts: { folder: boolean; file?: string; readFails?: boolean; elsewhere?: string[] }) {
  const opened: string[] = [];
  const handlers: Record<string, ((file: unknown) => void)[]> = {};
  const settings = mergeSettings(undefined);
  let saved = 0;
  const app: any = {
    vault: {
      on: (name: string, callback: (file: unknown) => void) => ((handlers[name] ??= []).push(callback), {}),
      getAbstractFileByPath: (p: string) => {
        const path = p.normalize("NFC");
        if (opts.folder && path === FOLDER) return new TFolder();
        if (opts.file !== undefined && path === CHAPTER) return Object.assign(new TFile(), { path });
        return null;
      },
      getAllLoadedFiles: () => (opts.elsewhere ?? []).map((path) => Object.assign(new TFolder(), { path })),
      cachedRead: async () => {
        if (opts.readFails) throw new Error("ENOENT");
        return opts.file ?? "";
      },
    },
    setting: { open: () => opened.push("open"), openTabById: (id: string) => opened.push(id) },
    metadataCache: { getFirstLinkpathDest: () => null },
    workspace: { requestSaveLayout: () => {} },
  };
  const indexer: any = { countFor: () => 0, notesFor: () => [], chapterMentionsFor: () => [], mentionsFor: () => [], onUpdate: () => () => {} };
  const media: any = { forVerse: () => [], resolve: () => null };
  const view = new BibleReaderView({ app } as any, {
    settings: () => settings,
    indexer,
    media,
    excludeFolder: async () => {},
    persistSettings: async () => {
      saved++;
    },
  });
  (view as any).app = app;
  return { view, opened, settings, saved: () => saved, handlers };
}

const all = (el: El): El[] => [el, ...el.children.flatMap(all)];
const texts = (el: El) => all(el).map((e) => e.text).join(" | ");
const byClass = (el: El, cls: string) => all(el).filter((e) => e.cls.split(/\s+/).includes(cls));

/** Lets the harness's vault find and read the chapter from now on. */
function harnessFile(env: ReturnType<typeof harness>, file: TFile): TFile {
  const app = (env.view as any).app;
  const find = app.vault.getAbstractFileByPath;
  app.vault.getAbstractFileByPath = (p: string) => (p.normalize("NFC") === CHAPTER ? file : find(p));
  app.vault.cachedRead = async () => "# 1. Mose 1\n\n###### 1\nAm Anfang erfundener Text.\n";
  return file;
}

describe("Reader — a chapter that cannot be shown", () => {
  it("names the missing Bible folder in an empty vault and offers the settings", async () => {
    const { view, opened } = harness({ folder: false });
    await view.onOpen();
    await view.gotoPosition(MOSE, 1, null);

    const root = (view as any).contentEl as El;
    expect(texts(root)).toContain(`Der Bibel-Ordner „${FOLDER}“ wurde nicht gefunden.`);
    const button = byClass(root, "bsc-study-empty-btn").find((b) => b.text === "Einstellungen öffnen")!;
    expect(button).toBeDefined();
    (button.onclick as () => void)();
    expect(opened).toEqual(["open", "bible-study-companion"]);
  });

  it("says on iPhone and iPad that the Bible comes from the Mac with the sync", async () => {
    const { Platform } = await import("obsidian");
    Platform.isMobile = true;
    try {
      const { view } = harness({ folder: false });
      await view.onOpen();
      await view.gotoPosition(MOSE, 1, null);
      expect(texts((view as any).contentEl as El)).toContain("Die Bibel wird am Mac eingerichtet");
    } finally {
      Platform.isMobile = false;
    }
  });

  it("offers a Bible found elsewhere in the vault and takes it on one click", async () => {
    const { view, settings, saved } = harness({
      folder: false,
      elsewhere: ["Resources", "Resources/Bibel", "Resources/Bibel/01 1. Mose", "Resources/Bibel/66 Offenbarung"],
    });
    await view.onOpen();
    await view.gotoPosition(MOSE, 1, null);

    const root = (view as any).contentEl as El;
    expect(texts(root)).toContain("Im Vault liegt eine Bibel unter „Resources/Bibel“.");
    const use = byClass(root, "bsc-study-empty-btn").find((b) => b.text === "Diesen Ordner verwenden")!;
    (use.onclick as () => void)();
    expect(settings.bibleFolder).toBe("Resources/Bibel");
    expect(settings.mediaIndexPath, "the media index stays outside the Bible folder (E6)").toBe(
      "_System/Medien/medien-index.md",
    );
    expect(saved()).toBe(1);
  });

  it("draws the chapter as soon as its file arrives, without a page turn", async () => {
    const env = harness({ folder: true });
    await env.view.onOpen();
    await env.view.gotoPosition(MOSE, 1, null);
    expect(texts((env.view as any).contentEl)).toContain("1. Mose 1 wurde nicht gefunden.");

    // The sync brings the file a moment later.
    const file = Object.assign(new TFile(), { path: CHAPTER });
    const later = harnessFile(env, file);
    for (const handler of env.handlers.create ?? []) handler(later);
    await new Promise((r) => setTimeout(r, 0));
    expect(texts((env.view as any).contentEl)).toContain("Am Anfang");
  });

  it("names the chapter when only that file is missing", async () => {
    const { view } = harness({ folder: true });
    await view.onOpen();
    await view.gotoPosition(MOSE, 1, null);

    const t = texts((view as any).contentEl);
    expect(t).toContain("1. Mose 1 wurde nicht gefunden.");
    expect(t).toContain(CHAPTER);
  });

  it("treats an unreadable file like a missing one instead of failing the redraw", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { view } = harness({ folder: true, file: "# x", readFails: true });
    await view.onOpen();
    await expect(view.gotoPosition(MOSE, 1, null)).resolves.not.toThrow();

    expect(texts((view as any).contentEl)).toContain("wurde nicht gefunden");
    warn.mockRestore();
  });

  it("says so for a file without a single verse, and does not crash", async () => {
    const { view } = harness({ folder: true, file: "# 1. Mose 1\n\n***\n\n" });
    await view.onOpen();
    await view.gotoPosition(MOSE, 1, null);

    expect(texts((view as any).contentEl)).toContain("Keine Verse gefunden");
  });
});
