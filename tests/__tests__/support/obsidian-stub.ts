/**
 * Obsidian boiled down to what the adapters actually touch.
 *
 * The Obsidian-free core was right — but it obscured the fact that the
 * adapters are perfectly checkable once Obsidian is boiled down to a few dozen
 * lines. Every bug that could cost data sat in views/ and indexers/ and had
 * therefore been seen by no test.
 *
 * Explicitly not a reconstruction of the real API: only what BibleReaderView,
 * StudyPane and VaultVerseIndexer need stands here.
 */
import { El, fakeDokument } from "./fakedom";
import { load as yamlLoad } from "js-yaml";
import { StateField } from "@codemirror/state";
export class TFile { path = ""; basename = ""; extension = "md"; stat = { mtime: 0 }; }
export class TFolder {}
export class Notice {
  noticeEl = new El();
  constructor(public msg?: unknown, public timeout?: number) {
    (globalThis as any).__notices ??= [];
    (globalThis as any).__notices.push(msg);
    ((globalThis as any).__noticeObjs ??= []).push(this);
    if (typeof msg === "string") {
      this.noticeEl.text = msg;
    }
  }
  hide() {
    this.noticeEl.empty();
  }
}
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
  /** Hung into the document while open, as Obsidian does — views ask the DOM, not the test. */
  containerEl = new El("div", "modal-container");
  /** The modal's key scope, as Obsidian gives every modal one. */
  scope: Scope = new Scope();
  constructor(public app?: unknown) {}
  open() {
    ((globalThis as any).__openModals ??= []).push(this);
    fakeDokument.body.appendChild(this.containerEl);
    (this as any).onOpen?.();
  }
  close() {
    const openFence = (globalThis as any).__openModals as Modal[] | undefined;
    const i = openFence?.indexOf(this) ?? -1;
    if (i >= 0) openFence!.splice(i, 1);
    this.containerEl.remove();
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
  disabled = false;
  setDisabled(d: boolean) { this.disabled = d; return this; }
  setButtonText(t: string) { this.text = t; return this; }
  setCta() { this.cta = true; return this; }
  setWarning() { this.warning = true; return this; }
  onClick(fn: () => void) { this.klick = fn; return this; }
}
export class FuzzySuggestModal {
  limit = 0;
  modalEl = new El("div");
  constructor(public app?: unknown) {}
  setPlaceholder() {}
  onOpen() {}
  onClose() {}
}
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
  register(_cleanup: () => void) {}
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
export class PluginSettingTab {
  containerEl = new El();
  /** As Obsidian's: the app the tab was made with (a test may pass `{}`). */
  app: any;
  constructor(public a?: unknown, public b?: unknown) {
    this.app = a ?? {};
  }
}
export class MarkdownRenderChild { constructor(public containerEl?: unknown) {} }
export class Plugin {}
export class MenuItem {
  title = "";
  icon = "";
  warning = false;
  onClickHandler?: () => void;
  setTitle(t: string) { this.title = t; return this; }
  setIcon(i: string) { this.icon = i; return this; }
  setWarning(w: boolean) { this.warning = w; return this; }
  onClick(cb: () => void) { this.onClickHandler = cb; return this; }
}

export class Menu {
  items: MenuItem[] = [];
  addItem(cb: (item: MenuItem) => void) {
    const item = new MenuItem();
    cb(item);
    this.items.push(item);
    return this;
  }
  addSeparator() { return this; }
  showAtMouseEvent(_e: unknown) { return this; }
  showAtPosition(_pos: { x: number; y: number }, _doc?: Document) { return this; }
}
/** A component whose every method answers with itself — enough to build a settings row. */
function inertComponent(): any {
  const self: any = new Proxy(() => self, { get: () => self, apply: () => self });
  return self;
}

/**
 * A toggle or dropdown that keeps its value, options and change handler, so a
 * test can read and flip it. Anything else asked of it answers with itself.
 */
export class ChoiceComponent {
  value: unknown = undefined;
  options: [string, string][] = [];
  disabled = false;
  private handler: ((value: any) => unknown) | null = null;
  setValue(value: unknown) { this.value = value; return this; }
  addOption(value: string, label: string) { this.options.push([value, label]); return this; }
  setDisabled(disabled: boolean) { this.disabled = disabled; return this; }
  onChange(handler: (value: any) => unknown) { this.handler = handler; return this; }
  /** What the user choosing `value` does. */
  async choose(value: unknown) { this.value = value; await this.handler?.(value); }
}

function choiceComponent(): ChoiceComponent {
  const component = new ChoiceComponent();
  const proxy: any = new Proxy(component, {
    get: (target, prop) => (prop in target ? (target as any)[prop] : () => proxy),
  });
  return proxy;
}

/** A settings text area that keeps its change handler, so a test can type into it. */
export class TextAreaComponent {
  inputEl = new El();
  value = "";
  private handler: ((value: string) => unknown) | null = null;
  setPlaceholder(_text: string) { return this; }
  setValue(value: string) { this.value = value; return this; }
  onChange(handler: (value: string) => unknown) { this.handler = handler; return this; }
  /** What typing `text` into the field does. */
  async type(text: string) { this.value = text; await this.handler?.(text); }
}

/** A settings text input that keeps its change handler, so a test can type into it. */
export class TextComponent {
  inputEl = new El();
  value = "";
  placeholder = "";
  private handler: ((value: string) => unknown) | null = null;
  setPlaceholder(text: string) { this.placeholder = text; return this; }
  setValue(value: string) { this.value = value; return this; }
  onChange(handler: (value: string) => unknown) { this.handler = handler; return this; }
  /** What typing `text` into the field does. */
  async type(text: string) { this.value = text; await this.handler?.(text); }
}

export class Setting {
  /** Every button in this row, in build order. */
  buttons: ButtonComponent[] = [];
  /** Every text field in this row, in build order. */
  texts: TextComponent[] = [];
  /** Every text area in this row, in build order. */
  textAreas: TextAreaComponent[] = [];
  name = "";
  desc = "";
  settingEl = new El();
  nameEl = new El();
  descEl = new El();
  controlEl = new El();
  constructor(public container?: unknown) {
    ((globalThis as any).__settings ??= []).push(this);
  }
  setName(n: string) { this.name = n; return this; }
  setDesc(d: string) { this.desc = d; this.descEl.setText(d); return this; }
  setClass(c: string) { this.settingEl.addClass(c); return this; }
  setHeading() { return this; }
  /** Every toggle and dropdown in this row, in build order. */
  choices: ChoiceComponent[] = [];
  disabled = false;
  setDisabled(disabled: boolean) { this.disabled = disabled; return this; }
  addDropdown(build: (c: any) => unknown) { const c = choiceComponent(); this.choices.push(c); build(c); return this; }
  addToggle(build: (c: any) => unknown) { const c = choiceComponent(); this.choices.push(c); build(c); return this; }
  addSlider(build: (c: any) => unknown) { build(inertComponent()); return this; }
  addText(build: (c: TextComponent) => unknown) {
    const text = new TextComponent();
    this.texts.push(text);
    build(text);
    return this;
  }
  addTextArea(build: (c: TextAreaComponent) => unknown) {
    const area = new TextAreaComponent();
    this.textAreas.push(area);
    build(area);
    return this;
  }
  addButton(build: (k: ButtonComponent) => unknown) {
    const button = new ButtonComponent();
    this.buttons.push(button);
    ((globalThis as any).__buttons ??= []).push(button);
    build(button);
    return this;
  }
}
export const MarkdownView = class {};
export const Platform = { isMobile: false, isPhone: false, isMacOS: true, isDesktopApp: true };
/** Parsing HTML is beyond the fake DOM: the text stands as one element's text. */
export function sanitizeHTMLToDom(html: string): El {
  const el = new El();
  el.text = html.replace(/<[^>]+>/g, "");
  return el;
}
export class FileSystemAdapter { getBasePath(): string { return ""; } }
export async function requestUrl(_request: unknown): Promise<{ json: unknown }> {
  throw new Error("no network in tests");
}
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
