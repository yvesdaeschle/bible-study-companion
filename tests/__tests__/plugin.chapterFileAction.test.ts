import { describe, expect, it } from "vitest";
import { MarkdownView } from "obsidian";
import { pluginHarness } from "./support/pluginHarness";

/**
 * A chapter file opened as text — from Obsidian's search, the file list or a
 * bookmark — offers „In der Bibel öffnen“ in its header. Other notes do not.
 */

function markdownView(path: string) {
  const actions: { label: string; run: () => void; removed: boolean }[] = [];
  const view = Object.assign(new (MarkdownView as any)(), {
    file: { path },
    addAction: (_icon: string, label: string, run: () => void) => {
      const entry = { label, run, removed: false };
      actions.push(entry);
      return { remove: () => (entry.removed = true) };
    },
  });
  return { view, actions };
}

describe("„In der Bibel öffnen“ on a chapter file", () => {
  it("adds the button to a chapter file, not to a note, and takes it away when the view moves on", async () => {
    const chapter = markdownView("_System/Bibel/19 Psalm/Psalm 23.md");
    const note = markdownView("Notes/Predigt.md");
    const leaves = [{ view: chapter.view }, { view: note.view }];
    const { plugin, handlers } = pluginHarness({ leaves: { markdown: leaves } });
    await plugin.onload();
    const opened: string[] = [];
    (plugin as any).showRef = async (book: { name: string }, ch: number) => void opened.push(`${book.name} ${ch}`);

    handlers["file-open"].forEach((h) => h());
    expect(chapter.actions.map((a) => a.label)).toEqual(["In der Bibel öffnen"]);
    expect(note.actions).toEqual([]);

    chapter.actions[0].run();
    expect(opened).toEqual(["Psalm 23"]);

    chapter.view.file = { path: "Notes/Andere.md" };
    handlers["file-open"].forEach((h) => h());
    expect(chapter.actions[0].removed).toBe(true);
  });
});
