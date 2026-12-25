import { vi } from "vitest";
import BibleStudyCompanionPlugin from "../../../src/main";

/**
 * The plugin, built against a hand-made `app`, with everything it registers
 * collected for the test to look at.
 *
 * `commands` holds every command definition by id; `handlers` every callback
 * given to `workspace.on`, by event name. `leaves` maps a view type to the leaves
 * `getLeavesOfType` should return; `workspace` overrides or adds workspace members.
 */
export interface HarnessOptions {
  leaves?: Record<string, unknown[]>;
  workspace?: Record<string, unknown>;
}

export interface RegisteredCommand {
  id: string;
  name: string;
  callback?: () => void;
  checkCallback?: (checking: boolean) => boolean | void;
  editorCallback?: (editor: unknown) => void;
  editorCheckCallback?: (checking: boolean, editor: unknown) => boolean | void;
}

export function pluginHarness(options: HarnessOptions = {}) {
  const commands: Record<string, RegisteredCommand> = {};
  const handlers: Record<string, ((...args: any[]) => void)[]> = {};

  const app: any = {
    vault: {
      on: () => ({}),
      getMarkdownFiles: () => [],
      getAbstractFileByPath: () => null,
    },
    workspace: {
      on: (name: string, callback: (...args: any[]) => void) => {
        (handlers[name] ??= []).push(callback);
        return {};
      },
      onLayoutReady: (callback: () => void) => callback(),
      getLeavesOfType: (type: string) => options.leaves?.[type] ?? [],
      requestSaveLayout: () => {},
      ...options.workspace,
    },
    metadataCache: { getFileCache: () => null },
  };

  const plugin = new BibleStudyCompanionPlugin(app, {} as any);
  // The Obsidian stub's Plugin is bare; supply what onload() reaches for.
  Object.assign(plugin as any, {
    app,
    loadData: async () => null,
    saveData: async () => {},
    addRibbonIcon: () => ({ addEventListener() {} }),
    addCommand: (command: RegisteredCommand) => {
      commands[command.id] = command;
    },
    addSettingTab: () => {},
    registerView: () => {},
    registerEvent: () => {},
    registerMarkdownPostProcessor: () => {},
    registerEditorExtension: () => {},
    registerDomEvent: () => {},
    register: () => {},
  });

  return { plugin, app, commands, handlers };
}

/** A context-menu stand-in that records the items added to it. */
export function fakeMenu() {
  const items: { title: string; icon: string; click?: () => void }[] = [];
  const menu = {
    items,
    addItem(build: (item: any) => void) {
      const item: { title: string; icon: string; click?: () => void } = { title: "", icon: "" };
      const api = {
        setTitle: (title: string) => ((item.title = title), api),
        setIcon: (icon: string) => ((item.icon = icon), api),
        onClick: (click: () => void) => ((item.click = click), api),
      };
      build(api);
      items.push(item);
      return menu;
    },
    addSeparator: () => menu,
  };
  return menu;
}

export { vi };
