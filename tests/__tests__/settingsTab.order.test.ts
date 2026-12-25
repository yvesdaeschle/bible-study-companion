import { describe, expect, it } from "vitest";
import { TFile, TFolder } from "obsidian";
import { BibleStudySettingTab } from "../../src/settings/SettingsTab";
import { mergeSettings } from "../../src/core/settings";
import { El } from "./support/fakedom";

/** E19: what one uses daily first, setting up after; typed paths checked at once. Paths invented. */
function setup(existing: Record<string, "file" | "folder">) {
  (globalThis as any).__settings = [];
  const plugin: any = {
    settings: mergeSettings(undefined),
    saveSettings: async () => {},
  };
  const app: any = {
    vault: {
      getAbstractFileByPath: (p: string) =>
        existing[p] === "folder" ? Object.assign(new TFolder(), { path: p }) : existing[p] === "file" ? Object.assign(new TFile(), { path: p }) : null,
    },
  };
  new BibleStudySettingTab(app, plugin).display();
  const rows = () => (globalThis as any).__settings as any[];
  const row = (name: string) => rows().filter((r) => r.name === name).pop();
  const status = (name: string): string => {
    const find = (e: El): El | undefined => (e.cls.split(/\s+/).includes("bsc-path-status") ? e : e.children.map(find).find(Boolean));
    return find(row(name).controlEl)?.text ?? "";
  };
  return { rows, row, status };
}

describe("Settings page — order (E19)", () => {
  it("puts the daily settings before setting up", () => {
    const names = setup({}).rows().map((r) => r.name);
    const at = (name: string) => {
      const i = names.indexOf(name);
      expect(i, name).toBeGreaterThanOrEqual(0);
      return i;
    };
    expect(at("Bibel")).toBeLessThan(at("Ordner und Dateien"));
    expect(at("Ordner und Dateien")).toBeLessThan(at("Erweitert"));
  });
});

describe("Settings page — typed paths checked at once (E19)", () => {
  it("says „gefunden“ or „nicht da“ beside each path, and again after typing", async () => {
    const s = setup({ "_System/Bibel": "folder", "_System/Medien/medien-index.md": "file" });
    expect(s.status("Ordner der Bibel")).toBe("gefunden");
    expect(s.status("Datei der Medien-Zuordnung")).toBe("gefunden");
    await s.row("Ordner der Bibel").texts[0].type("Bibel");
    expect(s.status("Ordner der Bibel")).toBe("nicht da");
    await s.row("Ordner der Bibel").texts[0].type("_System/Bibel/");
    expect(s.status("Ordner der Bibel")).toBe("gefunden");
  });

  it("does not take a file for a folder", () => {
    const s = setup({ "_System/Bibel": "file" });
    expect(s.status("Ordner der Bibel")).toBe("nicht da");
  });
});
