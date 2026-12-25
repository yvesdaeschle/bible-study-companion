import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { MediaDeleteModal, type MediaDeleteAction } from "../../src/modals/MediaDeleteModal";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import type { MediaHit } from "../../src/indexers/MediaIndexManager";

describe("MediaDeleteModal", () => {
  const target = { book: BIBLE_BOOKS[0], chapter: 49, verse: 14 };

  it("offers both options when the file exists in the vault", async () => {
    const file = Object.assign(new TFile(), { path: "Resources/Medien/bild.png" });
    const medium: MediaHit = {
      file: "Resources/Medien/bild.png",
      kind: "image",
      resolved: file,
      source: "index",
    };

    let selected: MediaDeleteAction | null = null;
    const modal = new MediaDeleteModal(
      {} as any,
      medium,
      target,
      "Testbild",
      async (action) => {
        selected = action;
      },
    );

    modal.onOpen();

    const buttons = modal.contentEl.querySelectorAll("button.bsc-media-delete-btn");
    expect(buttons.length).toBe(2);

    // Klick auf "Verknüpfung aufheben und Datei löschen" (zweiter Button)
    const deleteBtn = buttons[1] as HTMLButtonElement;
    expect(deleteBtn.textContent).toContain("Verknüpfung aufheben und Datei löschen");
    deleteBtn.click();

    expect(selected).toBe("delete");
  });

  it("says that Obsidian's setting decides where the file goes, and names no place", async () => {
    // The code deletes through the file manager, which follows that setting.
    const file = Object.assign(new TFile(), { path: "Resources/Medien/bild.png" });
    const medium: MediaHit = {
      file: "Resources/Medien/bild.png",
      kind: "image",
      resolved: file,
      source: "index",
    };
    const modal = new MediaDeleteModal({} as any, medium, target, "Testbild", async () => {});

    modal.onOpen();

    const said = modal.contentEl.textContent;
    expect(said).toContain("Gelöschte Dateien");
    expect(said).not.toContain("Papierkorb");
  });

  it("offers only unlink when the file is missing from the vault", async () => {
    const medium: MediaHit = {
      file: "Resources/Medien/nicht-da.png",
      kind: "image",
      resolved: null,
      source: "index",
    };

    let selected: MediaDeleteAction | null = null;
    const modal = new MediaDeleteModal(
      {} as any,
      medium,
      target,
      "Fehlende Datei",
      async (action) => {
        selected = action;
      },
    );

    modal.onOpen();

    const buttons = modal.contentEl.querySelectorAll("button.bsc-media-delete-btn");
    expect(buttons.length).toBe(1);

    const unlinkBtn = buttons[0] as HTMLButtonElement;
    expect(unlinkBtn.textContent).toContain("Nur Verknüpfung aufheben");
    unlinkBtn.click();

    expect(selected).toBe("unlink");
  });
});

describe("MediaDeleteModal and other verses", () => {
  const target = { book: BIBLE_BOOKS[0], chapter: 49, verse: 14 };
  const file = Object.assign(new TFile(), { path: "A/bild.png" });
  const medium: MediaHit = { file: "A/bild.png", kind: "image", resolved: file, source: "index" };

  it("says where the file also hangs before it is deleted", () => {
    const modal = new MediaDeleteModal({} as any, medium, target, "Bild", async () => {}, ["Johannes 3:16"]);
    modal.onOpen();
    expect(modal.contentEl.textContent).toContain("Die Datei hängt auch an Johannes 3:16");
  });

  it("says nothing when this verse is the only one", () => {
    const modal = new MediaDeleteModal({} as any, medium, target, "Bild", async () => {});
    modal.onOpen();
    expect(modal.contentEl.textContent).not.toContain("hängt auch");
  });
});
