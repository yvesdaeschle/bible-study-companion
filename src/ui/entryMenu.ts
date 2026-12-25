import { Menu } from "obsidian";
import type { PopoverEntry } from "../core/menus";

/**
 * Fills an Obsidian `Menu` from the same entries the reader's popover draws.
 *
 * One list, two renderings: the reader shows the entries as a bar of symbols,
 * the study pane's "…" as a labelled menu. The overflow's entries follow the
 * main ones behind a separator, in the same order as in the bar.
 */
export function fillMenu(menu: Menu, entries: PopoverEntry[]): Menu {
  for (const entry of entries) {
    if (entry.kind === "overflow") {
      menu.addSeparator();
      let group: string | undefined;
      for (const action of entry.actions) {
        if (group !== undefined && action.group !== group) menu.addSeparator();
        group = action.group;
        addAction(menu, action.label, action.icon, action.run);
      }
      continue;
    }
    addAction(menu, entry.label, entry.icon, entry.run);
  }
  return menu;
}

function addAction(menu: Menu, title: string, icon: string, run: () => void): void {
  menu.addItem((item) => {
    item.setTitle(title);
    item.setIcon(icon);
    item.onClick(run);
  });
}
