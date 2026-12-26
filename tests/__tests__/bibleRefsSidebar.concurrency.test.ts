import { describe, it, expect, vi } from "vitest";
import { TFile } from "obsidian";
import { BibleRefsSidebarView } from "../../src/views/BibleRefsSidebarView";

interface FileSpec {
  path: string;
  content: string;
  delay?: number;
}

function createFakeEnv(fileSpecs: FileSpec[]) {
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
  const delayMap = new Map(fileSpecs.map((d) => [d.path, d.delay ?? 1]));
  const listeners: Record<string, ((...a: any[]) => void)[]> = {};

  let activeFile: TFile | null = null;
  let activeEditorPath: string | null = null;
  let activeEditorGetter: (() => string) | null = null;

  const app: any = {
    vault: {
      cachedRead: (file: TFile) => {
        const delay = delayMap.get(file.path) ?? 1;
        const text = contentMap.get(file.path) ?? "";
        return new Promise<string>((resolve) => setTimeout(() => resolve(text), delay));
      },
    },
    workspace: {
      getActiveFile: () => activeFile,
      getActiveViewOfType: () => {
        if (activeEditorPath && activeEditorGetter) {
          return {
            file: fileMap.get(activeEditorPath),
            editor: {
              getValue: activeEditorGetter,
            },
          };
        }
        return null;
      },
      on: (name: string, fn: (...a: any[]) => void) => {
        (listeners[name] ??= []).push(fn);
        return {};
      },
      off: (name: string, fn: (...a: any[]) => void) => {
        listeners[name] = (listeners[name] ?? []).filter((l) => l !== fn);
      },
    },
  };

  const leaf: any = { app };

  return {
    app,
    leaf,
    fileMap,
    setActiveFile: (path: string | null) => {
      activeFile = path ? fileMap.get(path) ?? null : null;
    },
    setActiveEditor: (path: string | null, getter: (() => string) | null) => {
      activeEditorPath = path;
      activeEditorGetter = getter;
    },
    setFileDelay: (path: string, delay: number) => {
      delayMap.set(path, delay);
    },
    fire: (name: string, ...args: unknown[]) => {
      for (const fn of listeners[name] ?? []) fn(...args);
    },
    listenerCount: (name: string) => (listeners[name] ?? []).length,
  };
}

describe("BibleRefsSidebarView — concurrency & debouncing", () => {
  it("discards late-arriving rescan from a previous note when a newer note resolves first", async () => {
    const env = createFakeEnv([
      { path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu.", delay: 50 },
      { path: "Notes/b.md", content: "Jesaja 40:8 ist hier zitiert.", delay: 5 },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    // Initial note A is active, trigger note change to A
    env.setActiveFile("Notes/a.md");
    env.fire("file-open", env.fileMap.get("Notes/a.md"));

    // Almost immediately, user switches to note B with a much faster read delay
    env.setActiveFile("Notes/b.md");
    env.fire("file-open", env.fileMap.get("Notes/b.md"));

    // Wait long enough for both slow (50ms) and fast (5ms) to finish
    await new Promise((resolve) => setTimeout(resolve, 80));

    // Must show note B, NOT the slower, late-arriving note A!
    expect(view.getCurrentFile()?.path).toBe("Notes/b.md");

    await view.onClose();
  });

  it("draws the new note when a switch fires two events back to back", async () => {
    const env = createFakeEnv([
      { path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu." },
      { path: "Notes/b.md", content: "Jesaja 40:8 und Johannes 3:16." },
    ]);
    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/a.md");
    env.setActiveEditor("Notes/a.md", () => "Siehe 1. Mose 49:14 dazu.");
    env.fire("file-open", env.fileMap.get("Notes/a.md"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(view.contentEl.querySelector(".bsc-refs-title")?.textContent).toBe("a");

    // Switching notes: Obsidian reports the new leaf and the opened file at
    // once. The editor buffer is read synchronously, so the second scan starts
    // while the first is still on its way to the drawing.
    env.setActiveFile("Notes/b.md");
    env.setActiveEditor("Notes/b.md", () => "Jesaja 40:8 und Johannes 3:16.");
    env.fire("active-leaf-change", null);
    env.fire("file-open", env.fileMap.get("Notes/b.md"));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(view.getCurrentFile()?.path).toBe("Notes/b.md");
    expect(view.contentEl.querySelector(".bsc-refs-title")?.textContent).toBe("b");
    expect(view.contentEl.querySelectorAll(".bsc-refs-item")).toHaveLength(2);

    await view.onClose();
  });

  it("debounces rapid editor changes and only executes the latest edit with 250ms debounce", async () => {
    vi.useFakeTimers();
    try {
      const env = createFakeEnv([
        { path: "Notes/a.md", content: "1. Mose 1:1" },
      ]);

      const view = new BibleRefsSidebarView(env.leaf);
      await view.onOpen();

      env.setActiveFile("Notes/a.md");

      // Typing triggers rapid editor-change events
      env.fire("editor-change");
      vi.advanceTimersByTime(100);
      env.fire("editor-change");
      vi.advanceTimersByTime(100);
      env.fire("editor-change");

      // 200ms since last keystroke (less than 250ms debounce)
      vi.advanceTimersByTime(200);
      expect(view.getScanRun()).toBe(0);

      // Now pass the 250ms debounce threshold (additional 60ms => 260ms total)
      vi.advanceTimersByTime(60);
      expect(view.getScanRun()).toBe(1);

      await view.onClose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads directly from active editor buffer if available rather than waiting for disk flush", async () => {
    let diskReadCount = 0;
    const env = createFakeEnv([
      { path: "Notes/a.md", content: "Old disk content: 1. Mose 1:1" },
    ]);
    const origCachedRead = env.app.vault.cachedRead;
    env.app.vault.cachedRead = (file: TFile) => {
      diskReadCount++;
      return origCachedRead(file);
    };

    const editorContent = "New editor buffer: Jesaja 40:8";
    env.setActiveEditor("Notes/a.md", () => editorContent);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/a.md");
    await view.rescan();

    // References should be parsed from the editor buffer, not disk!
    expect(view.getCurrentReferences()).toHaveLength(1);
    expect(view.getCurrentReferences()[0].book.number).toBe(23); // Jesaja 40:8
    expect(diskReadCount).toBe(0);

    await view.onClose();
  });

  it("cancels pending debounce timers and cleans up listeners on onClose", async () => {
    vi.useFakeTimers();
    try {
      const env = createFakeEnv([
        { path: "Notes/a.md", content: "1. Mose 1:1" },
      ]);

      const view = new BibleRefsSidebarView(env.leaf);
      await view.onOpen();

      env.setActiveFile("Notes/a.md");

      expect(env.listenerCount("active-leaf-change")).toBeGreaterThan(0);
      expect(env.listenerCount("file-open")).toBeGreaterThan(0);
      expect(env.listenerCount("editor-change")).toBeGreaterThan(0);

      // Keystroke starts timer
      env.fire("editor-change");

      // Close view before debounce timer expires
      await view.onClose();

      // Advance time past debounce timer
      vi.advanceTimersByTime(600);
      // Run count should not have increased after close
      expect(view.getScanRun()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not let a slow read of the previous note overwrite the inactive state", async () => {
    const env = createFakeEnv([
      { path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu.", delay: 50 },
      { path: "Images/photo.png", content: "" },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/a.md");
    env.fire("file-open");
    env.setActiveFile("Images/photo.png");
    env.fire("file-open");

    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(view.getCurrentFile()).toBeNull();
    expect(view.contentEl.querySelectorAll(".bsc-refs-item")).toHaveLength(0);

    await view.onClose();
  });

  it("does not revive or render content when onClose happens during an in-flight rescan", async () => {
    const env = createFakeEnv([
      { path: "Notes/a.md", content: "Siehe 1. Mose 49:14 dazu.", delay: 40 },
    ]);

    const view = new BibleRefsSidebarView(env.leaf);
    await view.onOpen();

    env.setActiveFile("Notes/a.md");
    const pending = view.rescan(true);
    await view.onClose();
    await pending;

    expect(view.getCurrentFile()).toBeNull();
    expect(view.contentEl.querySelectorAll(".bsc-refs-item")).toHaveLength(0);
  });
});
