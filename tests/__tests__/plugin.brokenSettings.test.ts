import { describe, expect, it } from "vitest";
import { pluginHarness } from "./support/pluginHarness";

/** A data.json that cannot be read is kept, not silently replaced by the defaults. */
describe("plugin — unreadable settings", () => {
  it("keeps a broken data.json under a name of its own and says so", async () => {
    const files = new Map<string, string>([[".obsidian/plugins/bsc/data.json", '{"bibleFolder": "Bib']]);
    const { plugin, app } = pluginHarness();
    app.vault.adapter = {
      exists: async (p: string) => files.has(p),
      read: async (p: string) => files.get(p) ?? "",
      write: async (p: string, data: string) => void files.set(p, data),
    };
    (plugin as any).manifest = { dir: ".obsidian/plugins/bsc" };
    (globalThis as any).__notices = [];
    await (plugin as any).loadSettings();

    const kept = [...files.keys()].find((p) => p.includes("data.beschaedigt-"));
    expect(kept).toBeDefined();
    expect(files.get(kept!)).toBe('{"bibleFolder": "Bib');
    expect(((globalThis as any).__notices as string[]).join(" ")).toContain("ließen sich nicht lesen");
    expect(plugin.settings.bibleFolder).toBe("_System/Bibel");
  });

  it("says nothing on a first start without any data.json", async () => {
    const { plugin, app } = pluginHarness();
    app.vault.adapter = { exists: async () => false, read: async () => "", write: async () => {} };
    (plugin as any).manifest = { dir: ".obsidian/plugins/bsc" };
    (globalThis as any).__notices = [];
    await (plugin as any).loadSettings();
    expect((globalThis as any).__notices).toEqual([]);
  });
});
