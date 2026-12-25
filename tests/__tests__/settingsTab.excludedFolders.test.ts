import { beforeEach, describe, expect, it } from "vitest";
import { BibleStudySettingTab } from "../../src/settings/SettingsTab";
import { mergeSettings } from "../../src/core/settings";
import type { TextAreaComponent } from "./support/obsidian-stub";

/**
 * The excluded-folders field cleans what is typed, as the path fields do.
 *
 * `plugin-settings` says each folder is cleaned "like the other folder
 * settings". Loading did that; typing only trimmed, so `/Archiv` and `Archiv`
 * could both be stored until the next start.
 */

const ROW = "Ordner von der Erwähnungssuche ausnehmen";

function excludedFoldersField() {
  (globalThis as any).__settings = [];
  const plugin: any = {
    settings: mergeSettings(undefined),
    saveSettings: async () => {},
  };
  new BibleStudySettingTab({} as any, plugin).display();
  const row = ((globalThis as any).__settings as any[]).find((r) => r.name === ROW);
  return { plugin, field: row.textAreas[0] as TextAreaComponent };
}

describe("Settings page — excluded folders as they are typed", () => {
  beforeEach(() => {
    (globalThis as any).__settings = [];
  });

  it("stores the folders without slashes and spaces, without a restart", async () => {
    const { plugin, field } = excludedFoldersField();

    await field.type("/Archiv/\n Vorlagen \n\n");

    expect(plugin.settings.excludedFolders).toEqual(["Archiv", "Vorlagen"]);
  });

  it("drops a line that is only slashes", async () => {
    const { plugin, field } = excludedFoldersField();

    await field.type("/\nNotes");

    expect(plugin.settings.excludedFolders).toEqual(["Notes"]);
  });
});

describe("Settings page — notes section rows", () => {
  function tab(extra: Record<string, unknown> = {}) {
    (globalThis as any).__settings = [];
    const plugin: any = {
      settings: mergeSettings(undefined),
      saveSettings: async () => {},
      ...extra,
    };
    new BibleStudySettingTab({ workspace: { openLinkText: () => {} } } as any, plugin).display();
    const rows = (globalThis as any).__settings as any[];
    return { plugin, row: (name: string) => rows.find((r) => r.name === name) };
  }

  it("stores „Eigenschaften mit Bibelstellen“ one per line, cleaned (E7)", async () => {
    const { plugin, row } = tab();
    await (row("Eigenschaften mit Bibelstellen").textAreas[0] as TextAreaComponent).type(" tagestext \n\nthema\ntagestext");
    expect(plugin.settings.referenceProperties).toEqual(["tagestext", "thema"]);
  });

  it("stores „Ordner für Archiv-Hinweis ignorieren“ one per line, cleaned", async () => {
    const { plugin, row } = tab();
    await (row("Ordner für Archiv-Hinweis ignorieren").textAreas[0] as TextAreaComponent).type(" /Aufzeichnungen/ \n\nNotizen\n");
    expect(plugin.settings.ignoredArchiveHintFolders).toEqual(["Aufzeichnungen", "Notizen"]);
  });
});
