import { describe, it, expect, vi } from "vitest";
import { Component } from "obsidian";
import { MentionList } from "../../src/views/studyMentions";
import { mergeSettings } from "../../src/core/settings";
import { El } from "../__tests__/support/fakedom";

function allWithClass(el: El, cls: string): El[] {
  const hit = el.cls.split(/\s+/).includes(cls) ? [el] : [];
  return [...hit, ...el.children.flatMap((child) => allWithClass(child, cls))];
}

describe("MentionList — overflow banner and ignore action", () => {
  const makeMentions = (folder: string, count: number): any[] =>
    Array.from({ length: count }, (_, i) => ({
      file: { path: `${folder}/Note${i}.md`, basename: `Note${i}` },
      mention: { line: i + 1, matchText: "1Mo 1:1" },
      snippet: {
        text: `Text ${i}`,
        matchStart: 0,
        matchEnd: 7,
        truncatedBefore: false,
        truncatedAfter: false,
      },
    }));

  it("shows overflow banner with 'Nicht mehr vorschlagen' and exclude button when folder dominates", async () => {
    const app: any = { workspace: { getActiveViewOfType: () => null }, vault: { cachedRead: () => Promise.resolve("") } };
    const excludeFolder = vi.fn().mockResolvedValue(undefined);
    const ignoreArchiveFolder = vi.fn().mockResolvedValue(undefined);
    const settings = mergeSettings({ ignoredArchiveHintFolders: [] });

    const list = new MentionList(app, excludeFolder, () => settings, ignoreArchiveFolder);
    const parent = new El("div");
    const mentions = makeMentions("Aufzeichnungen", 25);

    await list.draw(parent as any, new Component(), mentions);

    const banner = allWithClass(parent, "bsc-study-uebermacht");
    expect(banner.length).toBe(1);
    expect(banner[0].textContent).toContain("25 von 25 Erwähnungen stehen in „Aufzeichnungen“");

    const ignoreBtn = allWithClass(banner[0], "bsc-study-uebermacht-ignore")[0];
    expect(ignoreBtn).toBeDefined();
    expect(ignoreBtn.textContent).toBe("Nicht mehr vorschlagen");

    const excludeBtn = allWithClass(banner[0], "bsc-chip")[0];
    expect(excludeBtn).toBeDefined();
    expect(excludeBtn.textContent).toBe("„Aufzeichnungen“ ausnehmen");
  });

  it("clicking 'Nicht mehr vorschlagen' invokes ignoreArchiveFolder and removes the banner", async () => {
    const app: any = { workspace: { getActiveViewOfType: () => null }, vault: { cachedRead: () => Promise.resolve("") } };
    const excludeFolder = vi.fn().mockResolvedValue(undefined);
    const ignoreArchiveFolder = vi.fn().mockResolvedValue(undefined);
    const settings = mergeSettings({ ignoredArchiveHintFolders: [] });

    const list = new MentionList(app, excludeFolder, () => settings, ignoreArchiveFolder);
    const parent = new El("div");
    const mentions = makeMentions("Aufzeichnungen", 25);

    await list.draw(parent as any, new Component(), mentions);

    const banner = allWithClass(parent, "bsc-study-uebermacht")[0];
    const ignoreBtn = allWithClass(banner, "bsc-study-uebermacht-ignore")[0];

    await (ignoreBtn.onclick as any)();

    expect(ignoreArchiveFolder).toHaveBeenCalledWith("Aufzeichnungen");
    // Banner should be removed from parent
    expect(allWithClass(parent, "bsc-study-uebermacht").length).toBe(0);
  });

  it("does not show overflow banner if folder is in ignoredArchiveHintFolders", async () => {
    const app: any = { workspace: { getActiveViewOfType: () => null }, vault: { cachedRead: () => Promise.resolve("") } };
    const excludeFolder = vi.fn().mockResolvedValue(undefined);
    const ignoreArchiveFolder = vi.fn().mockResolvedValue(undefined);
    const settings = mergeSettings({ ignoredArchiveHintFolders: ["Aufzeichnungen"] });

    const list = new MentionList(app, excludeFolder, () => settings, ignoreArchiveFolder);
    const parent = new El("div");
    const mentions = makeMentions("Aufzeichnungen", 25);

    await list.draw(parent as any, new Component(), mentions);

    expect(allWithClass(parent, "bsc-study-uebermacht").length).toBe(0);
  });

  it("clicking exclude button calls excludeFolder", async () => {
    const app: any = { workspace: { getActiveViewOfType: () => null }, vault: { cachedRead: () => Promise.resolve("") } };
    const excludeFolder = vi.fn().mockResolvedValue(undefined);
    const ignoreArchiveFolder = vi.fn().mockResolvedValue(undefined);
    const settings = mergeSettings({});

    const list = new MentionList(app, excludeFolder, () => settings, ignoreArchiveFolder);
    const parent = new El("div");
    const mentions = makeMentions("_Archive", 25);

    await list.draw(parent as any, new Component(), mentions);

    const banner = allWithClass(parent, "bsc-study-uebermacht")[0];
    const excludeBtn = allWithClass(banner, "bsc-chip")[0];

    await (excludeBtn.onclick as any)();

    expect(excludeFolder).toHaveBeenCalledWith("_Archive");
  });
});
