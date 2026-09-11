import { describe, it, expect } from "vitest";
import { berechneNeueVersion } from "../../scripts/version-bump.mjs";

describe("version-bump.mjs", () => {
  it("erhöht die Patch-Version standardmäßig", () => {
    expect(berechneNeueVersion("0.9.0", "patch")).toBe("0.9.1");
    expect(berechneNeueVersion("0.9.0")).toBe("0.9.1");
    expect(berechneNeueVersion("1.2.9")).toBe("1.2.10");
  });

  it("erhöht die Minor-Version und setzt Patch zurück", () => {
    expect(berechneNeueVersion("0.9.5", "minor")).toBe("0.10.0");
    expect(berechneNeueVersion("1.0.3", "minor")).toBe("1.1.0");
  });

  it("erhöht die Major-Version und setzt Minor und Patch zurück", () => {
    expect(berechneNeueVersion("0.9.5", "major")).toBe("1.0.0");
  });

  it("akzeptiert eine explizite Versionsangabe", () => {
    expect(berechneNeueVersion("0.9.0", "1.0.0-beta.1")).toBe("1.0.0-beta.1");
  });

  it("wirft einen Fehler bei ungültiger Versionsnummer", () => {
    expect(() => berechneNeueVersion("ungültig")).toThrow();
  });
});
