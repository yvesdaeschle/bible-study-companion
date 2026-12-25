import { describe, expect, it } from "vitest";
import { MediaPickerModal } from "../../src/modals/MediaPickerModal";

const app = (paths: string[]) =>
  ({ vault: { getFiles: () => paths.map((path) => ({ path, basename: path, stat: { mtime: 0 } })) } }) as any;

describe("MediaPickerModal — nothing to pick", () => {
  it("says how a file gets into the vault when it holds no media yet", () => {
    const picker = new MediaPickerModal(app(["Notiz.md"]), () => {});
    expect((picker as any).emptyStateText).toContain("noch kein Bild, Audio oder PDF");
  });

  it("says only that nothing matches when media exist", () => {
    const picker = new MediaPickerModal(app(["Karte.png"]), () => {});
    expect((picker as any).emptyStateText).toContain("Keine passende Datei");
  });
});
