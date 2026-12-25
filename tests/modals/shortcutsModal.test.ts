import { describe, expect, it } from "vitest";
import { shortcutSections } from "../../src/modals/ShortcutsModal";

/** The shortcuts overview (critique 4.1): the words of DESIGN.md and the keys of the platform. */
describe("shortcutSections", () => {
  const all = (mac: boolean) => shortcutSections(mac).flatMap((s) => [s.title, ...s.shortcuts.flatMap((e) => [e.description, ...e.keys])]);

  it("writes „und“ and „schließen“, and calls the selection's menu by its name", () => {
    const words = all(true).join(" ");
    expect(words).not.toContain("&");
    expect(words).not.toContain("schliessen");
    expect(shortcutSections(true).map((s) => s.title)).toContain("Auswahlmenü");
  });

  it("shows ⌘ on a Mac and Ctrl elsewhere", () => {
    expect(all(true)).toContain("⌘K");
    expect(all(true).some((k) => k.startsWith("Ctrl"))).toBe(false);
    expect(all(false)).toContain("Ctrl+K");
    expect(all(false).some((k) => k.includes("⌘"))).toBe(false);
  });

  it("names the history list on „Zurück“", () => {
    expect(all(true).join(" ")).toContain("Verlauf");
  });
});
