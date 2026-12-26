import { describe, it, expect, beforeEach } from "vitest";
import { TFile } from "obsidian";
import { QuickInsertModal } from "../../src/modals/QuickInsertModal";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";

/**
 * Quick insert and the verse not yet read.
 *
 * `loadVerse()` sets `this.reference` synchronously but `this.verse` only after the
 * file access. `runAction("quote")` checked only `this.reference`. Confirming the
 * *prefilled* reference with ⇧↵ before the chapter file had been read produced
 * a quote block with no verse text — no notice, no hint. The fastest route
 * (select the reference in the text, shortcut, confirm) is exactly the one at
 * risk, and that is what the prefill is for.
 */

// fakedom kennt kein <input>.select().
(El.prototype as any).select = () => {};

const CHAPTER = `# 1. Mose 49

###### 14
Ịssachar ist ein Beispielvers mit Unterpunkt.

###### 15
Er wird sehen, dass der Ruheort gut ist.
`;

function buildApp(readDurationMs: number, markdown: string | null = CHAPTER) {
  const inserted: string[] = [];
  const file = Object.assign(new TFile(), {
    path: "_System/Bibel/01 1. Mose/1. Mose 49.md",
    basename: "1. Mose 49",
    extension: "md",
  });
  const editor = {
    getSelection: () => "",
    replaceSelection: (t: string) => inserted.push(t),
  };
  const app = {
    workspace: {
      getActiveViewOfType: () => ({ editor, leaf: {} }),
      setActiveLeaf: () => {},
    },
    vault: {
      getAbstractFileByPath: (p: string) =>
        markdown !== null && p === file.path ? file : null,
      cachedRead: () =>
        new Promise<string>((res) => setTimeout(() => res(markdown ?? ""), readDurationMs)),
    },
  } as any;
  return { app, inserted };
}

function openPicker(app: unknown, prefill: string) {
  const modal = new QuickInsertModal(
    app as never,
    () => mergeSettings(undefined),
    () => {},
    prefill,
  );
  modal.open();
  return modal;
}

describe("QuickInsertModal — confirmed at once, before the file is read", () => {
  beforeEach(() => { (globalThis as any).__notices = []; });

  it("waits for the verse text instead of inserting an empty quote", async () => {
    // 40 ms: a cold file on a slow disk, or a vault in the cloud.
    const { app, inserted } = buildApp(40);
    const modal = openPicker(app, "1Mo 49:14-15");

    await (modal as any).runAction("quote");

    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toContain("Ịssachar");
    expect(inserted[0]).toContain("Er wird sehen");
  });

  it("returns the same when the read was waited out anyway", async () => {
    const { app, inserted } = buildApp(40);
    const modal = openPicker(app, "1Mo 49:14-15");
    await new Promise((r) => setTimeout(r, 120));

    await (modal as any).runAction("quote");

    expect(inserted[0]).toContain("Ịssachar");
  });

  it("says so instead of writing an empty quote block when the file is missing", async () => {
    const { app, inserted } = buildApp(5, null);
    const modal = openPicker(app, "1Mo 49:14-15");

    await (modal as any).runAction("quote");

    expect(inserted, "nothing inserted").toHaveLength(0);
    expect(((globalThis as any).__notices ?? []).join(" ")).toContain("nicht gelesen werden");
  });

  it("link and embed do not need the wording and still go immediately", async () => {
    const { app, inserted } = buildApp(5, null);
    const linkModal = openPicker(app, "1Mo 49:14-15");
    await (linkModal as any).runAction("link");

    const embedModal = openPicker(app, "1Mo 49:14-15");
    await (embedModal as any).runAction("embed");

    expect(inserted).toEqual([
      "[[1. Mose 49#14|1Mo 49:14, 15]]",
      "![[1. Mose 49#14-15]]",
    ]);
  });

  it("ignores double-submit and actions after close", async () => {
    const { app, inserted } = buildApp(50, "# 1. Mose 49\n\n###### 14\nỊssachar.\n\n###### 15\nRuheort.\n");
    const doubleModal = openPicker(app, "1Mo 49:14-15");
    await Promise.all([
      (doubleModal as any).runAction("link"),
      (doubleModal as any).runAction("embed"),
    ]);
    expect(inserted).toHaveLength(1);

    const closedModal = openPicker(app, "1Mo 49:14-15");
    const pending = (closedModal as any).runAction("quote");
    closedModal.close();
    await pending;
    expect(inserted).toHaveLength(1);
  });

  it("falls back to 'open' on Enter with no editor open", async () => {
    let opened: any = null;
    const app = {
      workspace: {
        getActiveViewOfType: () => null,
        setActiveLeaf: () => {},
      },
      vault: {
        getAbstractFileByPath: () => null,
        cachedRead: () => Promise.resolve(""),
      },
    } as any;

    const modal = new QuickInsertModal(
      app,
      () => mergeSettings(undefined),
      (ref) => { opened = ref; },
      "1Mo 49:14",
    );
    modal.open();

    // Tastendruck Enter simulieren
    let prevented = false;
    (modal as any).onKey({
      key: "Enter",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      preventDefault: () => { prevented = true; },
    } as any);

    // Auf den Lesevorgang warten
    await (modal as any).load;

    expect(prevented).toBe(true);
    expect(opened).not.toBeNull();
    expect(opened?.book?.shortName).toBe("1Mo");
    expect(opened?.chapter).toBe(49);
    expect(opened?.startVerse).toBe(14);
  });
});

describe("QuickInsertModal — with no note open", () => {
  function openWithoutEditor() {
    const app = {
      workspace: { getActiveViewOfType: () => null, setActiveLeaf: () => {} },
      vault: { getAbstractFileByPath: () => null, cachedRead: async () => "" },
    } as any;
    const modal = new QuickInsertModal(app, () => mergeSettings(undefined), () => {}, "");
    modal.open();
    return modal;
  }

  const actionButtons = (e: El): El[] => [
    ...(e.cls.split(/\s+/).includes("bsc-quick-action") ? [e] : []),
    ...e.children.flatMap(actionButtons),
  ];

  it("dims the three insert actions and leaves „open in the reader“ alone", () => {
    const modal = openWithoutEditor();

    const buttons = actionButtons((modal as any).contentEl as El);

    expect(buttons).toHaveLength(4);
    const dimmed = buttons.filter((b) => b.hasClass("is-disabled"));
    expect(dimmed, "link, quote, embed").toHaveLength(3);
    expect(buttons[0].hasClass("is-disabled"), "open stays usable").toBe(false);
    expect(dimmed[0].getAttribute("title")).toBe("Keine Notiz offen zum Einfügen");
  });
});

describe("QuickInsertModal — critique 4.10", () => {
  const actionButtons = (e: El): El[] => [
    ...(e.cls.split(/\s+/).includes("bsc-quick-action") ? [e] : []),
    ...e.children.flatMap(actionButtons),
  ];

  it("highlights the action Enter runs: „Als Link einfügen“ with a note open", () => {
    const { app } = buildApp(0);
    const modal = openPicker(app, "");
    const primary = actionButtons((modal as any).contentEl as El).filter((b) => b.hasClass("is-primary"));
    expect(primary).toHaveLength(1);
    expect(primary[0].textContent).toContain("Als Link einfügen");
  });

  it("names the passage, not its book number and file path, and announces it", async () => {
    const { app } = buildApp(0);
    const modal = openPicker(app, "1mo 49:14");
    await new Promise((r) => setTimeout(r, 400));
    const status = (modal as any).statusEl as El;
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toContain("1. Mose 49:14");
    expect(status.textContent).not.toContain("Buch 1");
    expect(status.textContent).not.toContain(".md");
  });
});

describe("QuickInsertModal — critique 5.12", () => {
  const status = (modal: QuickInsertModal) => (modal as unknown as { statusEl: El }).statusEl;
  const actions = (modal: QuickInsertModal) => (modal as unknown as { actionsEl: El }).actionsEl;

  it("says a verse that is not there in the announced line, not as a success", async () => {
    const { app } = buildApp(0);
    const modal = openPicker(app, "1Mo 49:40");
    await (modal as unknown as { load: Promise<void> }).load;
    expect(status(modal).textContent).toContain("✕ Vers 40 steht nicht in 1. Mose 49");
    expect(status(modal).textContent).not.toContain("✓");
  });

  it("lets the actions wait while no passage is recognised", async () => {
    const { app } = buildApp(0);
    const modal = openPicker(app, "");
    await (modal as unknown as { load: Promise<void> }).load;
    expect(actions(modal).hasClass("is-waiting")).toBe(true);
    expect(actions(modal).children.every((b) => b.getAttribute("aria-disabled") === "true")).toBe(true);
    const field = (modal as unknown as { queryInput: El }).queryInput;
    field.value = "1Mo 49:14";
    await (modal as unknown as { startReading(): Promise<void> }).startReading();
    expect(actions(modal).hasClass("is-waiting")).toBe(false);
    expect((modal as unknown as { modalEl: El }).modalEl.getAttribute("aria-label")).toBe("Bibelstelle einfügen");
  });

  it("flushes pending debounced input before executing an action (no stale reference)", async () => {
    const { app, inserted } = buildApp(0);
    const modal = openPicker(app, "1Mo 49:14");
    await (modal as unknown as { load: Promise<void> }).load;

    const field = (modal as unknown as { queryInput: El }).queryInput;
    field.value = "Joh 3:16";
    // Simulate typing without waiting for the 100ms debounce to expire.
    field.fire("input");

    await (modal as any).runAction("link");
    expect(inserted).toEqual(["[[Johannes 3#16|Joh 3:16]]"]);
  });
});
