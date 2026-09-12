import { describe, it, expect } from "vitest";
import { TFile } from "obsidian";
import { MediaDeleteModal, type MediaDeleteAction } from "../../src/modals/MediaDeleteModal";
import { BIBLE_BOOKS } from "../../src/data/bibleBooks";
import type { MediaHit } from "../../src/indexers/MediaIndexManager";

describe("MediaDeleteModal", () => {
  const target = { book: BIBLE_BOOKS[0], chapter: 49, verse: 14 };

  it("bietet beide Optionen an, wenn die Datei im Vault existiert", async () => {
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

    // Klick auf "Verknüpfung aufheben & Datei löschen" (zweiter Button)
    const deleteBtn = buttons[1] as HTMLButtonElement;
    expect(deleteBtn.textContent).toContain("Verknüpfung aufheben & Datei löschen");
    deleteBtn.click();

    expect(selected).toBe("delete");
  });

  it("bietet nur Unlink an, wenn die Datei im Vault fehlt", async () => {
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
