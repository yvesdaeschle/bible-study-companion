import { describe, it, expect } from "vitest";
import { TFile, MarkdownView } from "obsidian";
import { BibleRefsSidebarView } from "../../src/views/BibleRefsSidebarView";
import { asFake } from "./support/fakedom";

interface FileSpec {
  path: string;
  content: string;
  headings?: { heading: string; level: number; position: { start: { line: number } } }[];
}

function createLanesTestEnv(fileSpecs: FileSpec[]) {
  const fileMap = new Map(
    fileSpecs.map((d) => [
      d.path,
      Object.assign(new TFile(), {
        path: d.path,
        basename: d.path.split("/").pop()!.replace(/\.md$/, ""),
        extension: d.path.split(".").pop() || "md",
      }),
    ]),
  );
  const contentMap = new Map(fileSpecs.map((d) => [d.path, d.content]));
  const headingMap = new Map(fileSpecs.map((d) => [d.path, d.headings ?? []]));

  let activeFile: TFile | null = null;
  let activeViewPath: string | null = null;
  const openLeafPaths = new Set<string>();

  const makeMarkdownLeaf = (path: string) => {
    const file = fileMap.get(path) ?? null;
    const view = Object.assign(Object.create(MarkdownView.prototype), {
      file,
      editor: { getValue: () => contentMap.get(path) ?? "" },
    });
    return { view };
  };

  const app: any = {
    vault: {
      cachedRead: (file: TFile) => Promise.resolve(contentMap.get(file.path) ?? ""),
      read: (file: TFile) => Promise.resolve(contentMap.get(file.path) ?? ""),
      getAbstractFileByPath: (p: string) => fileMap.get(p) ?? null,
      on: () => ({}),
      off: () => ({}),
    },
    metadataCache: {
      getFileCache: (file: TFile) => ({
        headings: headingMap.get(file.path) ?? [],
      }),
      on: () => ({}),
      off: () => ({}),
    },
    workspace: {
      getActiveFile: () => activeFile,
      getActiveViewOfType: (type: unknown) =>
        type === MarkdownView && activeViewPath ? makeMarkdownLeaf(activeViewPath).view : null,
      getLeavesOfType: (type: string) =>
        type === "markdown" ? Array.from(openLeafPaths).map((p) => makeMarkdownLeaf(p)) : [],
      onLayoutReady: (cb: () => void) => cb(),
      on: () => ({}),
      off: () => ({}),
    },
  };

  const leaf: any = { app };

  return {
    app,
    leaf,
    setActiveFile: (path: string | null) => {
      activeFile = path ? fileMap.get(path) ?? null : null;
    },
    setContent: (path: string, content: string) => contentMap.set(path, content),
    setHeadings: (path: string, headings: NonNullable<FileSpec["headings"]>) => headingMap.set(path, headings),
  };
}

describe("BibleRefsSidebarView — the metadata cache a step behind (critique 5.9)", () => {
  it("draws the note's sections once its headings arrive, though the text is the same", async () => {
    const content = "## Montag\nJoh 3:16 gelesen.\n\n## Mittwoch\nPs 23:1.";
    const env = createLanesTestEnv([{ path: "Notes/woche.md", content }]);
    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();
    env.setActiveFile("Notes/woche.md");
    await view.rescan();
    expect(asFake(view.contentEl).querySelectorAll(".bsc-lane-row")).toHaveLength(0);

    env.setHeadings("Notes/woche.md", [
      { heading: "Montag", level: 2, position: { start: { line: 0 } } },
      { heading: "Mittwoch", level: 2, position: { start: { line: 3 } } },
    ]);
    // What the cache's „changed“ leads to: a quiet rescan.
    await view.rescan(false);
    expect(view.getCurrentLanes().map((lane) => lane.heading)).toEqual(["Montag", "Mittwoch"]);
    expect(asFake(view.contentEl).querySelectorAll(".bsc-lane-row")).toHaveLength(2);
  });
});

describe("BibleRefsSidebarView — redraws only when the references change", () => {
  it("keeps the drawn list while typing changes only the note's text", async () => {
    const env = createLanesTestEnv([{ path: "Notes/a.md", content: "Dazu Joh 3:16 lesen." }]);
    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();
    env.setActiveFile("Notes/a.md");
    await view.rescan();
    const before = asFake(view.contentEl).querySelector(".bsc-refs-row");
    expect(before).not.toBeNull();

    env.setContent("Notes/a.md", "Dazu Joh 3:16 lesen, und noch ein Gedanke.");
    await view.rescan(false);
    expect(asFake(view.contentEl).querySelector(".bsc-refs-row"), "same element, not rebuilt").toBe(before);

    env.setContent("Notes/a.md", "Dazu Joh 3:16 lesen, dann Röm 8:28.");
    await view.rescan(false);
    expect(asFake(view.contentEl).querySelector(".bsc-refs-row"), "a new reference redraws").not.toBe(before);
    expect(view.getCurrentReferences()).toHaveLength(2);
  });

  it("shows a note without headings as a plain list, with no lane to open", async () => {
    const env = createLanesTestEnv([{ path: "Notes/a.md", content: "Dazu Joh 3:16 lesen." }]);
    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();
    env.setActiveFile("Notes/a.md");
    await view.rescan();
    expect(asFake(view.contentEl).querySelectorAll(".bsc-lane-row")).toHaveLength(0);
    expect(asFake(view.contentEl).querySelectorAll(".bsc-refs-row")).toHaveLength(1);
  });
});

describe("BibleRefsSidebarView — Heading Lanes", () => {
  it("groups references into H2 and H3 lanes and places pre-heading refs in (ohne Abschnitt)", async () => {
    const env = createLanesTestEnv([
      {
        path: "Notes/predigt.md",
        content: [
          "Einleitender Gedanke 1Mo 1:1",
          "",
          "## Predigt über die Liebe",
          "Dazu Joh 3:16 und Joh 3:17 lesen.",
          "",
          "### Gebet und Fürbitte",
          "Röm 8:28 gibt uns Trost.",
        ].join("\n"),
        headings: [
          { heading: "Predigt über die Liebe", level: 2, position: { start: { line: 2 } } },
          { heading: "Gebet und Fürbitte", level: 3, position: { start: { line: 5 } } },
        ],
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/predigt.md");
    await view.rescan();

    const lanes = view.getCurrentLanes();
    expect(lanes).toHaveLength(3);

    expect(lanes[0].heading).toBeNull();
    expect(lanes[0].refs).toHaveLength(1);
    expect(lanes[0].refs[0].book.name).toBe("1. Mose");

    expect(lanes[1].heading).toBe("Predigt über die Liebe");
    expect(lanes[1].level).toBe(2);
    expect(lanes[1].refs).toHaveLength(2);

    expect(lanes[2].heading).toBe("Gebet und Fürbitte");
    expect(lanes[2].level).toBe(3);
    expect(lanes[2].refs).toHaveLength(1);
    expect(lanes[2].refs[0].book.name).toBe("Römer");

    // Check DOM rendering: 3 lane rows
    const laneRows = asFake(view.contentEl).querySelectorAll(".bsc-lane-row");
    expect(laneRows).toHaveLength(3);

    // Lanes start open: their passages are what the sidebar is for.
    expect(laneRows[0].classList.contains("is-collapsed")).toBe(false);

    // Titles and counts in lane headers
    const title0 = laneRows[0].querySelector(".bsc-lane-title")?.textContent;
    expect(title0).toBe("(ohne Abschnitt)");
    const count0 = laneRows[0].querySelector(".bsc-lane-count")?.textContent;
    expect(count0).toBe("1");

    const title1 = laneRows[1].querySelector(".bsc-lane-title")?.textContent;
    expect(title1).toBe("Predigt über die Liebe");
    const count1 = laneRows[1].querySelector(".bsc-lane-count")?.textContent;
    expect(count1).toBe("2");

    // H3 lane has .bsc-lane--h3
    expect(laneRows[2].classList.contains("bsc-lane--h3")).toBe(true);
  });

  it("toggles lane expansion when clicking lane header", async () => {
    const env = createLanesTestEnv([
      {
        path: "Notes/studie.md",
        content: "## Thema\nJoh 3:16",
        headings: [{ heading: "Thema", level: 2, position: { start: { line: 0 } } }],
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/studie.md");
    await view.rescan();

    const laneRow = asFake(view.contentEl).querySelector(".bsc-lane-row")!;
    const laneHead = laneRow.querySelector(".bsc-lane-header")!;

    // Open at first
    expect(laneRow.classList.contains("is-collapsed")).toBe(false);

    // Click to collapse
    laneHead.click();
    expect(laneRow.classList.contains("is-collapsed")).toBe(true);

    // Click to open again
    laneHead.click();
    expect(laneRow.classList.contains("is-collapsed")).toBe(false);
  });

  it("allows the same reference to appear in different lanes and be expanded independently", async () => {
    const env = createLanesTestEnv([
      {
        path: "Notes/multi.md",
        content: [
          "## Erster Teil",
          "Joh 3:16",
          "",
          "## Zweiter Teil",
          "Joh 3:16",
        ].join("\n"),
        headings: [
          { heading: "Erster Teil", level: 2, position: { start: { line: 0 } } },
          { heading: "Zweiter Teil", level: 2, position: { start: { line: 3 } } },
        ],
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/multi.md");
    await view.rescan();

    const laneRows = asFake(view.contentEl).querySelectorAll(".bsc-lane-row");
    expect(laneRows).toHaveLength(2);

    const refRow1 = laneRows[0].querySelector(".bsc-refs-row")!;
    const refRow2 = laneRows[1].querySelector(".bsc-refs-row")!;

    const item1 = refRow1.querySelector(".bsc-refs-item")!;
    const item2 = refRow2.querySelector(".bsc-refs-item")!;

    // Expand ref in lane 1
    await item1.click();
    expect(refRow1.classList.contains("is-expanded")).toBe(true);
    expect(refRow2.classList.contains("is-expanded")).toBe(false);

    // Expand ref in lane 2
    await item2.click();
    expect(refRow1.classList.contains("is-expanded")).toBe(true);
    expect(refRow2.classList.contains("is-expanded")).toBe(true);

    // Collapse ref in lane 1
    await item1.click();
    expect(refRow1.classList.contains("is-expanded")).toBe(false);
    expect(refRow2.classList.contains("is-expanded")).toBe(true);
  });

  it("Bibeltexte anzeigen and Alles einklappen control all lanes and references", async () => {
    const env = createLanesTestEnv([
      {
        path: "Notes/all.md",
        content: [
          "## Abschnitt 1",
          "Joh 3:16",
          "",
          "## Abschnitt 2",
          "Röm 8:1",
        ].join("\n"),
        headings: [
          { heading: "Abschnitt 1", level: 2, position: { start: { line: 0 } } },
          { heading: "Abschnitt 2", level: 2, position: { start: { line: 3 } } },
        ],
      },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/all.md");
    await view.rescan();

    const actions = asFake(view.contentEl).querySelector(".bsc-refs-actions")!;
    expect(actions).not.toBeNull();

    const expandAllBtn = actions.querySelector(".bsc-refs-bulk-action")!;
    const collapseAllBtn = actions.querySelector(".bsc-card-act")!;

    expect(expandAllBtn.getAttribute("aria-label")).toBe("Bibeltexte anzeigen");
    expect(collapseAllBtn.getAttribute("aria-label")).toBe("Alles einklappen");

    // Click Bibeltexte anzeigen
    await expandAllBtn.click();

    const laneRows = asFake(view.contentEl).querySelectorAll(".bsc-lane-row");
    for (const lr of Array.from(laneRows)) {
      expect(lr.classList.contains("is-collapsed")).toBe(false);
    }

    const refRows = asFake(view.contentEl).querySelectorAll(".bsc-refs-row");
    for (const rr of Array.from(refRows)) {
      expect(rr.classList.contains("is-expanded")).toBe(true);
    }

    // Click Alles einklappen
    collapseAllBtn.click();

    for (const lr of Array.from(laneRows)) {
      expect(lr.classList.contains("is-collapsed")).toBe(true);
    }

    for (const rr of Array.from(refRows)) {
      expect(rr.classList.contains("is-expanded")).toBe(false);
    }
  });

  it("mention card in MentionList toggles is-collapsed class", async () => {
    const { MentionList } = await import("../../src/views/studyMentions");
    const { Component } = await import("obsidian");

    const env = createLanesTestEnv([]);
    const mentionList = new MentionList(env.app, async () => {});
    const { El } = await import("./support/fakedom");
    const container = new El("div");
    const host = new Component();

    const hit: any = {
      file: { path: "Notes/other.md", basename: "other" },
      mention: { line: 42, matchText: "Joh 3:16" },
      snippet: { text: "Siehe Joh 3:16 im Kontext", matchStart: 6, matchEnd: 14, truncatedBefore: false, truncatedAfter: false },
    };

    await mentionList.draw(container as any, host, [hit]);

    const card = container.querySelector(".bsc-card")!;
    expect(card).not.toBeNull();
    expect(card.classList.contains("is-collapsed")).toBe(false);

    const toggle = card.querySelector(".bsc-card-chevron")!;
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute("aria-label")).toBe("Notiz einklappen");

    // Click toggle to collapse
    toggle.click();
    expect(card.classList.contains("is-collapsed")).toBe(true);
    expect(toggle.getAttribute("aria-label")).toBe("Notiz ausklappen");

    // Click toggle to expand
    toggle.click();
    expect(card.classList.contains("is-collapsed")).toBe(false);
    expect(toggle.getAttribute("aria-label")).toBe("Notiz einklappen");
  });

  describe("keyboard operation", () => {
    async function drawn() {
      const env = createLanesTestEnv([
        {
          path: "Notes/predigt.md",
          content: ["## Liebe", "Joh 3:16 und Röm 8:28."].join("\n"),
          headings: [{ heading: "Liebe", level: 2, position: { start: { line: 0 } } }],
        },
      ]);
      const view = new BibleRefsSidebarView(env.leaf);
      await view.onOpen();
      env.setActiveFile("Notes/predigt.md");
      await view.rescan();
      return view;
    }
    const root = (view: BibleRefsSidebarView) => asFake(view.contentEl);
    const all = (el: ReturnType<typeof root>): ReturnType<typeof root>[] => [el, ...el.children.flatMap(all)];

    it("makes every lane header and reference row a button that says whether it is open", async () => {
      const view = await drawn();
      const heads = root(view).querySelectorAll(".bsc-lane-header");
      const rows = root(view).querySelectorAll(".bsc-refs-item");
      expect(heads).toHaveLength(1);
      expect(rows).toHaveLength(2);
      for (const el of [...heads, ...rows]) {
        expect(el.tag).toBe("button");
        expect(el.getAttribute("type")).toBe("button");
      }
      expect(heads[0].getAttribute("aria-expanded")).toBe("true");
      expect(rows.map((r) => r.getAttribute("aria-expanded"))).toEqual(["false", "false"]);

      await heads[0].click();
      expect(heads[0].getAttribute("aria-expanded")).toBe("false");
      await heads[0].click();
      await rows[0].click();
      expect(rows[0].getAttribute("aria-expanded")).toBe("true");
      await rows[0].click();
      expect(rows[0].getAttribute("aria-expanded")).toBe("false");
    });

    it("keeps aria-expanded right for expand all and collapse all", async () => {
      const view = await drawn();
      const button = (label: string) =>
        all(root(view)).find((e) => e.getAttribute("aria-label") === label)!;

      await button("Bibeltexte anzeigen").click();
      const toggles = () => [
        ...root(view).querySelectorAll(".bsc-lane-header"),
        ...root(view).querySelectorAll(".bsc-refs-item"),
      ];
      expect(toggles().map((e) => e.getAttribute("aria-expanded"))).toEqual(["true", "true", "true"]);

      await button("Alles einklappen").click();
      expect(toggles().map((e) => e.getAttribute("aria-expanded"))).toEqual(["false", "false", "false"]);
    });

    it("nests no button inside a lane header or a reference row", async () => {
      const view = await drawn();
      for (const el of [
        ...root(view).querySelectorAll(".bsc-lane-header"),
        ...root(view).querySelectorAll(".bsc-refs-item"),
      ]) {
        expect(all(el).filter((k) => k !== el && k.tag === "button")).toHaveLength(0);
      }
    });
  });
});
