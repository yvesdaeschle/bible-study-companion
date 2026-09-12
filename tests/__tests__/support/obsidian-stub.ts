/**
 * Obsidian boiled down to what the adapters actually touch.
 *
 * The Obsidian-free core was right — but it obscured the fact that the
 * adapters are perfectly checkable once Obsidian is boiled down to a few dozen
 * lines. Every bug that could cost data sat in views/ and indexers/ and had
 * therefore been seen by no test.
 *
 * Explicitly not a reconstruction of the real API: only what BibleReaderView,
 * StudyPane, VaultVerseIndexer and highlightWriter need stands here.
 */
import { El } from "./fakedom";
import { load as yamlLoad } from "js-yaml";
import { StateField } from "@codemirror/state";
export class TFile { path = ""; basename = ""; extension = "md"; stat = { mtime: 0 }; }
export class TFolder {}
export class Notice { constructor(public msg?: unknown) { (globalThis as any).__notices ??= []; (globalThis as any).__notices.push(msg); } }
/**
 * A modal boiled down far enough that the flow can be checked: open, build the
 * content, press a button, close.
 *
 * `__openModals` holds the open ones — so a test can see whether anything was
 * asked at all, and give the answer.
 */
export class Modal {
  contentEl = new El();
  modalEl = new El();
  constructor(public app?: unknown) {}
  open() {
    ((globalThis as any).__openModals ??= []).push(this);
    (this as any).onOpen?.();
  }
  close() {
    const openFence = (globalThis as any).__openModals as Modal[] | undefined;
    const i = openFence?.indexOf(this) ?? -1;
    if (i >= 0) openFence!.splice(i, 1);
    (this as any).onClose?.();
  }
}

/** A button as `Setting.addButton` passes it through. */
class ButtonComponent {
  buttonEl = new El("button");
  text = "";
  cta = false;
  warning = false;
  klick: (() => void) | null = null;
  setButtonText(t: string) { this.text = t; return this; }
  setCta() { this.cta = true; return this; }
  setWarning() { this.warning = true; return this; }
  onClick(fn: () => void) { this.klick = fn; return this; }
}
export class FuzzySuggestModal { limit = 0; constructor(public app?: unknown) {} setPlaceholder() {} }
export class Component {
  _children: Component[] = [];
  onload() {}
  onunload() {}
  addChild<T extends Component>(k: T): T { this._children.push(k); k.onload(); return k; }
  removeChild<T extends Component>(k: T): T {
    const i = this._children.indexOf(k);
    if (i >= 0) this._children.splice(i, 1);
    k.onunload();
    return k;
  }
  /**
   * What DOM events this component registered.
   *
   * Previously an empty dummy. That made it impossible to check *what* a view
   * hangs on — and that was exactly the bug on mobile: the selection menu hung
   * on `mouseup` alone, which never arrives there while selecting.
   */
  domEreignisse: { target: unknown; typ: string; callback?: (e: any) => void }[] = [];
  registerDomEvent(target: unknown, typ: string, callback?: (e: any) => void) {
    this.domEreignisse.push({ target, typ, callback });
  }
  /** Fires a registered listener — for gestures and keystrokes. */
  fireDomEvent(typ: string, event: unknown) {
    for (const e of this.domEreignisse) if (e.typ === typ) e.callback?.(event);
  }
  registerEvent() {}
  registerInterval() {}
}
export const MarkdownRenderer = {
  // For these tests it is enough that the text lands in the element.
  async render(_app: unknown, md: string, el: any, _src: string, _c: unknown) {
    el.createDiv({ text: md });
  },
};
export class ItemView extends Component {
  app: any;
  contentEl = new El();
  containerEl = new El();
  constructor(public leaf?: any) { super(); this.app = leaf?.app; }
  async setState(_s: unknown, _r: unknown) {}
  getState() { return {}; }
}
export class PluginSettingTab { constructor(public a?: unknown, public b?: unknown) {} }
export class MarkdownRenderChild { constructor(public containerEl?: unknown) {} }
export class Plugin {}
export class Menu {}
export class Setting {
  /** Every button in this row, in build order. */
  buttons: ButtonComponent[] = [];
  constructor(public container?: unknown) {}
  setName(_n: string) { return this; }
  setDesc(_d: string) { return this; }
  setHeading() { return this; }
  addButton(build: (k: ButtonComponent) => unknown) {
    const button = new ButtonComponent();
    this.buttons.push(button);
    ((globalThis as any).__buttons ??= []).push(button);
    build(button);
    return this;
  }
}
export const MarkdownView = class {};
export const Platform = { isMobile: false };
export function setIcon(_el: unknown, _n: string) {}
export function normalizePath(p: string) { return p.normalize("NFC"); }
export function parseYaml(s: string): unknown { return yamlLoad(s); }
/**
 * Obsidian's marker for live preview.
 *
 * A real StateField, not a placeholder: only that way can
 * editor/livePreviewEmbeds.ts be installed into an EditorState at all. While
 * nothing stood here, the one file with a hard runtime error was the one file
 * no test could load.
 */
export const editorLivePreviewField = StateField.define<boolean>({
  create: () => true,
  update: (value) => value,
});

export class Scope {
  registered: { modifiers: any; key: any; func: any }[] = [];
  constructor(public parent?: any) {}
  register(modifiers: any, key: any, func: any) {
    const handler = { modifiers, key, func };
    this.registered.push(handler);
    return handler;
  }
  unregister(handler: any) {
    const i = this.registered.indexOf(handler);
    if (i >= 0) this.registered.splice(i, 1);
  }
}

export type EventRef = unknown;
export type TAbstractFile = { path: string };
export type App = any;
export type WorkspaceLeaf = any;
export type FuzzyMatch<T> = { item: T };
