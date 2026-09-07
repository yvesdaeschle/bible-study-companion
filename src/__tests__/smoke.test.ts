import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

describe("Projektgerüst", () => {
  it("führt Tests überhaupt aus", () => {
    expect(1 + 1).toBe(2);
  });

  it("hält manifest.json und package.json auf derselben Version", () => {
    const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    expect(manifest.version).toBe(pkg.version);
  });

  it("verwendet die Plugin-ID aus dem Auftrag", () => {
    const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
    expect(manifest.id).toBe("bible-study-companion");
  });

  it("führt jede Manifest-Version in versions.json", () => {
    const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
    const versionen = JSON.parse(readFileSync("versions.json", "utf8"));
    expect(Object.keys(versionen)).toContain(manifest.version);
  });
});
