import { describe, expect, it, vi } from "vitest";
import { errorReason, failureNotice } from "../../src/ui/failureNotice";

describe("errorReason", () => {
  it("says the usual system errors in German (critique 4.13)", () => {
    expect(errorReason(new Error("Folder already exists"))).toBe("Ordner oder Datei gibt es schon");
    expect(errorReason(new Error("File already exists."))).toBe("Ordner oder Datei gibt es schon");
    expect(errorReason(Object.assign(new Error("ENOENT: no such file or directory, open '/x'"), { code: "ENOENT" }))).toBe("Datei oder Ordner fehlt");
    expect(errorReason(new Error("EACCES: permission denied, open '/x'"))).toBe("keine Schreibrechte");
    expect(errorReason(new Error("ENOSPC: no space left on device"))).toBe("kein Speicherplatz mehr");
  });

  it("passes a German message through and hides unknown English text", () => {
    expect(errorReason("Die Notiz ist schon offen.")).toBe("Die Notiz ist schon offen.");
    expect(errorReason(new Error("Something unexpected happened in the renderer"))).toBe("unbekannter Fehler");
  });

  it("judges the words, not a path in them", () => {
    // `ensureFolder` throws „<path> ist eine Datei, kein Ordner.“ — a folder named
    // „the plan“ or a file „locked.md“ must not turn that into another reason.
    expect(errorReason(new Error("Notes/the plan ist eine Datei, kein Ordner."))).toBe("Notes/the plan ist eine Datei, kein Ordner.");
    expect(errorReason(new Error("Archiv/locked.md ist eine Datei, kein Ordner."))).toBe("Archiv/locked.md ist eine Datei, kein Ordner.");
  });

  it("accepts empty messages", () => {
    expect(errorReason(new Error(""))).toBe("unbekannter Fehler");
  });
});

describe("errorReason — a German message with words that are English too", () => {
  it("passes „Was tun“, „null“ and the like through instead of calling them English", () => {
    expect(errorReason(new Error("Die Sicherung ist beschädigt.\nWas tun: eine neue Sicherung wählen."))).toBe(
      "Die Sicherung ist beschädigt.\nWas tun: eine neue Sicherung wählen.",
    );
    expect(errorReason(new Error("Es wurden null Notizen gefunden, was nicht sein kann"))).toBe(
      "Es wurden null Notizen gefunden, was nicht sein kann",
    );
  });

  it("still calls an English one unknown", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(errorReason(new Error("The operation was aborted"))).toBe("unbekannter Fehler");
  });
});

describe("failure notices stay until clicked (E21)", () => {
  it("failureNotice has no timeout", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((failureNotice("Das Speichern hat nicht geklappt.", new Error("x"), "Versuche es erneut.") as unknown as { timeout: number }).timeout).toBe(0);
  });
});
