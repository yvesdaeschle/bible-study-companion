import { describe, it, expect, vi } from "vitest";
import { pluginHarness, fakeMenu } from "./support/pluginHarness";
import { COMMAND_NAMES } from "../../src/core/uiNames";
import { BIBLE_VIEW_TYPE } from "../../src/views/BibleReaderView";
import { BIBLE_REFS_SIDEBAR_VIEW_TYPE } from "../../src/views/BibleRefsSidebarView";

const IDS_BEFORE = [
  "open-bible",
  "open-bible-refs-sidebar",
  "open-bible-at-selection",
  "quick-insert",
  "add-pipes-active-note",
  "add-pipes-vault",
];

const RETIRED = ["scan-highlights", "toggle-study-pane", "move-media-index", "key-layer-report", "key-layer-reset"];

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the palette", () => {
  it("lists exactly the commands meant for users, under their names", async () => {
    const h = pluginHarness();
    await h.plugin.onload();

    expect(Object.keys(h.commands).sort()).toEqual(Object.keys(COMMAND_NAMES).sort());
    for (const [id, name] of Object.entries(COMMAND_NAMES)) expect(h.commands[id].name).toBe(name);
  });

  it("keeps every active id and drops retired ones", async () => {
    const h = pluginHarness();
    await h.plugin.onload();

    for (const id of IDS_BEFORE) expect(h.commands, id).toHaveProperty(id);
    for (const id of RETIRED) expect(h.commands, id).not.toHaveProperty(id);
  });

  it("offers 'open the marked reference' only for a selection that reads as one", async () => {
    const h = pluginHarness();
    await h.plugin.onload();
    const command = h.commands["open-bible-at-selection"];

    expect(command.editorCheckCallback!(true, { getSelection: () => "ein paar Worte" })).toBe(false);
    expect(command.editorCheckCallback!(true, { getSelection: () => " 1Mo 49:14 " })).toBe(true);
  });
});

describe("Persönliches Studium öffnen", () => {
  it("opens the Bible view and asks it to show its study pane", async () => {
    const reader = { showStudyPane: vi.fn() };
    const h = pluginHarness();
    await h.plugin.onload();
    const openBible = vi.spyOn(h.plugin, "openBible").mockResolvedValue(reader as never);

    h.commands["open-study"].callback!();
    await tick();

    expect(openBible).toHaveBeenCalledOnce();
    expect(reader.showStudyPane).toHaveBeenCalledOnce();
  });
});

describe("the editor's context menu", () => {
  async function menuFor(selection: string) {
    const h = pluginHarness();
    await h.plugin.onload();
    const menu = fakeMenu();
    for (const handler of h.handlers["editor-menu"] ?? []) handler(menu, { getSelection: () => selection });
    return { h, menu };
  }

  it("offers 'In der Bibel öffnen' for a selected reference, and it shows that passage", async () => {
    const { h, menu } = await menuFor("1Mo 49:14");
    const showRef = vi.spyOn(h.plugin, "showRef").mockResolvedValue(undefined);

    expect(menu.items.map((item) => item.title)).toEqual(["In der Bibel öffnen"]);
    menu.items[0].click!();

    expect(showRef).toHaveBeenCalledOnce();
    const [book, chapter, verse] = showRef.mock.calls[0];
    expect([book.number, chapter, verse]).toEqual([1, 49, 14]);
  });

  it("offers nothing for other words, or for no selection", async () => {
    expect((await menuFor("ein paar Worte")).menu.items).toEqual([]);
    expect((await menuFor("")).menu.items).toEqual([]);
  });
});

describe("what a saved layout stores", () => {
  it("keeps the two view type ids", () => {
    expect(BIBLE_VIEW_TYPE).toBe("bible-reader-view");
    expect(BIBLE_REFS_SIDEBAR_VIEW_TYPE).toBe("bible-refs-sidebar-view");
  });
});
