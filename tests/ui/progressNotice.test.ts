import { describe, expect, it } from "vitest";
import { withProgressNotice } from "../../src/ui/progressNotice";

describe("withProgressNotice", () => {
  it("returns the result and shows the message", async () => {
    (globalThis as any).__notices = [];
    expect(await withProgressNotice("Läuft …", async () => 42)).toBe(42);
    expect((globalThis as any).__notices).toContain("Läuft …");
  });
  it("rethrows after hiding the notice", async () => {
    await expect(withProgressNotice("Läuft …", async () => { throw new Error("x"); })).rejects.toThrow("x");
  });
});
