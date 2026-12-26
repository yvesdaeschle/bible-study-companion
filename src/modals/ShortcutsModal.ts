import { App, Modal, Platform, setIcon } from "obsidian";
import { isImeComposing, modalWindow, nameDialog, trapModalTab } from "../ui/dialog";

interface ShortcutEntry {
  keys: string[];
  description: string;
}

interface ShortcutSection {
  title: string;
  icon: string;
  shortcuts: ShortcutEntry[];
}

/**
 * What the overview lists. The modifier is the platform's: ⌘ on a Mac, Ctrl
 * elsewhere — the plugin's shortcuts take either (`metaKey || ctrlKey`).
 */
export function shortcutSections(mac: boolean): ShortcutSection[] {
  const mod = (key: string) => (mac ? `⌘${key}` : `Ctrl+${key}`);
  return [
    {
      title: "Bibel und Navigation",
      icon: "book-open",
      shortcuts: [
        { keys: ["j", "↓"], description: "Nächsten Vers anspringen und aktivieren" },
        { keys: ["k", "↑"], description: "Vorherigen Vers anspringen und aktivieren" },
        { keys: ["←", "→"], description: "Vorheriges / nächstes Kapitel" },
        { keys: ["/", mod("K")], description: "Springen: Bibelstelle eingeben" },
        { keys: ["↓"], description: "Auf „Zurück“: Verlauf öffnen" },
        { keys: ["Esc"], description: "Vers-Auswahl aufheben / Suche verlassen" },
        { keys: ["?"], description: "Diese Übersicht der Tastenkürzel anzeigen" },
      ],
    },
    {
      title: "Aktiver Vers (Schnellaktionen)",
      icon: "sparkles",
      shortcuts: [
        { keys: ["c"], description: "Vers mit Quellenangabe in die Zwischenablage kopieren" },
        { keys: ["↵", "v"], description: "Versmenü öffnen" },
      ],
    },
    {
      title: "Auswahlmenü",
      icon: "more-horizontal",
      shortcuts: [
        { keys: ["c"], description: "Auswahl mit Quellenangabe kopieren" },
        { keys: ["Esc"], description: "Menü schließen" },
      ],
    },
  ];
}

export class ShortcutsModal extends Modal {
  private focusTimer: number | null = null;
  private onTrapKeydown: ((event: KeyboardEvent) => void) | null = null;

  constructor(app: App) {
    super(app);
  }

  override onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.addClass("bsc-shortcuts-modal");
    contentEl.empty();

    const head = contentEl.createDiv({ cls: "bsc-shortcuts-header" });
    setIcon(head.createSpan({ cls: "bsc-shortcuts-header-icon" }), "keyboard");
    const title = head.createEl("h2", { text: "Tastenkürzel" });
    const win = modalWindow(modalEl);
    // A dialog by name, with the focus in it: it opened onto the page behind.
    nameDialog(modalEl, title);
    contentEl.setAttribute("tabindex", "-1");
    if (this.focusTimer !== null) win.clearTimeout(this.focusTimer);
    this.focusTimer = win.setTimeout(() => {
      this.focusTimer = null;
      contentEl.focus({ preventScroll: true });
    }, 0);
    // Keep Tab inside the dialog while letting reachable controls take focus.
    if (this.onTrapKeydown) modalEl.removeEventListener("keydown", this.onTrapKeydown);
    this.onTrapKeydown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || isImeComposing(event)) return;
      trapModalTab(modalEl, event, contentEl);
    };
    modalEl.addEventListener("keydown", this.onTrapKeydown);

    const p = Platform as { isMacOS?: boolean; isIosApp?: boolean; isPhone?: boolean };
    const sections = shortcutSections(Boolean(p.isMacOS || (p.isIosApp && !p.isPhone)));

    const grid = contentEl.createDiv({ cls: "bsc-shortcuts-grid" });
    for (const section of sections) {
      const secEl = grid.createDiv({ cls: "bsc-shortcuts-section" });
      const secHead = secEl.createDiv({ cls: "bsc-shortcuts-sec-head" });
      setIcon(secHead.createSpan({ cls: "bsc-shortcuts-sec-icon" }), section.icon);
      secHead.createEl("h3", { text: section.title });

      const list = secEl.createDiv({ cls: "bsc-shortcuts-list" });
      for (const item of section.shortcuts) {
        const row = list.createDiv({ cls: "bsc-shortcuts-row" });
        const keysEl = row.createDiv({ cls: "bsc-shortcuts-keys" });
        for (const k of item.keys) keysEl.createEl("kbd", { cls: "bsc-kbd", text: k });
        row.createSpan({ cls: "bsc-shortcuts-desc", text: item.description });
      }
    }
  }

  override onClose(): void {
    if (this.focusTimer !== null) {
      modalWindow(this.modalEl).clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    if (this.onTrapKeydown) {
      this.modalEl.removeEventListener("keydown", this.onTrapKeydown);
      this.onTrapKeydown = null;
    }
    this.contentEl.empty();
  }
}
