import { describe, it, expect, beforeEach } from "vitest";
import { TFile } from "obsidian";
import { convertActiveNote } from "../../src/obsidian/wikiLinkCommands";

/**
 * „Bibelstellen in Wiki-Links umwandeln (aktive Notiz)“: ask with a preview,
 * then write what the editor holds at that moment, as one undo step.
 */

const FOLDERS = { bibleFolder: "_System/Bibel", excludedFolders: ["Archiv"] };

function fileAt(path: string): TFile {
  const file = new TFile();
  file.path = path;
  return file;
}

/** A minimal editor over a string; `transaction` applies the changes like CodeMirror. */
function editor(initial: string) {
  let value = initial;
  const transactions: unknown[] = [];
  return {
    transactions,
    set: (text: string) => (value = text),
    getValue: () => value,
    offsetToPos: (offset: number) => ({ offset }),
    transaction: (tx: { changes: { from: { offset: number }; to: { offset: number }; text: string }[] }) => {
      transactions.push(tx);
      for (const change of [...tx.changes].sort((a, b) => b.from.offset - a.from.offset)) {
        value = value.slice(0, change.from.offset) + change.text + value.slice(change.to.offset);
      }
    },
  };
}

const notices = () => ((globalThis as any).__notices ?? []) as string[];
const openModals = () => ((globalThis as any).__openModals ?? []) as any[];
/** Clicks the prompt's confirming button — the last button of the last row. */
function confirm(): void {
  const settings = (globalThis as any).__settings as { buttons: { klick: (() => void) | null }[] }[];
  const buttons = settings[settings.length - 1].buttons;
  buttons[buttons.length - 1].klick!();
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  (globalThis as any).__notices = [];
  (globalThis as any).__openModals = [];
  (globalThis as any).__settings = [];
});

describe("convertActiveNote", () => {
  it("previews the changes with numbers, then writes what the editor holds now", async () => {
    const ed = editor("Siehe Joh 3:16 und 1Mo 49:33–50:2.");
    const info = { file: fileAt("Notes/Vortrag.md") };

    convertActiveNote({} as any, ed as any, info as any, FOLDERS);

    const prompt = openModals()[0];
    const text = prompt.contentEl.children.map((c: any) => c.text).join("\n");
    expect(text).toContain("2 Bibelstellen im Fließtext werden zum Wiki-Link");
    expect(text).toContain("Zeile 1: „1Mo 49:33–50:2“ → Link „1Mo 49:33-50:2“");

    // Typed while the prompt was open.
    ed.set("Neu: Ps 23:1\nSiehe Joh 3:16 und 1Mo 49:33–50:2.");
    confirm();
    await tick();

    expect(ed.getValue()).toBe(
      "Neu: [[Psalm 23#1|Ps 23:1]]\nSiehe [[Johannes 3#16|Joh 3:16]] und [[1. Mose 49#33|1Mo 49:33-50:2]].",
    );
    expect(ed.transactions).toHaveLength(1);
    expect(notices().at(-1)).toBe("3 Bibelstellen in Wiki-Links umgewandelt.");
  });

  it("writes nothing when the prompt is cancelled", () => {
    const ed = editor("Joh 3:16");
    convertActiveNote({} as any, ed as any, { file: fileAt("Notes/A.md") } as any, FOLDERS);

    openModals()[0].close();

    expect(ed.getValue()).toBe("Joh 3:16");
  });

  it("stays out of the Bible folder and excluded folders", () => {
    for (const path of ["_System/Bibel/43 Johannes/Johannes 3.md", "Archiv/x.md"]) {
      const ed = editor("Joh 3:16");
      convertActiveNote({} as any, ed as any, { file: fileAt(path) } as any, FOLDERS);
      expect(openModals()).toEqual([]);
      expect(ed.getValue()).toBe("Joh 3:16");
    }
    expect(notices()[0]).toContain("Ordner, den die Umwandlung auslässt");
  });

  it("says so when there is nothing to convert", () => {
    convertActiveNote({} as any, editor("`Joh 3:16` und [[Johannes 3#16]]") as any, { file: fileAt("A.md") } as any, FOLDERS);
    expect(openModals()).toEqual([]);
    expect(notices()[0]).toContain("Keine Bibelstellen im Fließtext");
  });

  it("writes through the vault when another note is shown meanwhile", async () => {
    const ed = editor("Joh 3:16");
    const info = { file: fileAt("Notes/A.md") };
    const stored = new Map([["Notes/A.md", "Davor\nJoh 3:16"]]);
    const app = {
      vault: {
        process: async (file: TFile, fn: (text: string) => string) => {
          stored.set(file.path, fn(stored.get(file.path) ?? ""));
        },
      },
    };
    convertActiveNote(app as any, ed as any, info as any, FOLDERS);

    info.file = fileAt("Notes/B.md");
    confirm();
    await tick();

    expect(stored.get("Notes/A.md")).toBe("Davor\n[[Johannes 3#16|Joh 3:16]]");
    expect(ed.getValue()).toBe("Joh 3:16");
  });
});

describe("previewChange — what the note will read (N5)", () => {
  it("names the short form the visible words become", async () => {
    const { previewChange } = await import("../../src/obsidian/wikiLinkCommands");
    expect(previewChange("Ruth 3:11", "[[Ruth 3#11|Rut 3:11]]")).toBe("„Ruth 3:11“ → Link „Rut 3:11“");
    expect(previewChange("Rut 3:11", "[[Ruth 3#11|Rut 3:11]]")).toBe("„Rut 3:11“ wird zum Link");
    expect(previewChange("Ruth 3:11", "[[Ruth 3#11\\|Rut 3:11]]")).toBe("„Ruth 3:11“ → Link „Rut 3:11“");
  });
});
