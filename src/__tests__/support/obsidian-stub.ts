/**
 * Obsidian, eingedampft auf das, was die Adapter tatsächlich anfassen.
 *
 * Der obsidianfreie Kern war richtig — aber er hat den Blick darauf verstellt,
 * dass die Adapter sehr wohl prüfbar sind, wenn man Obsidian auf ein paar
 * Dutzend Zeilen eindampft. Jeder Fehler, der Daten kosten konnte, sass in
 * views/ und indexers/ und war deshalb von keinem Test gesehen worden.
 *
 * Ausdrücklich keine Nachbildung der echten API: hier steht nur, was
 * BibleReaderView, StudyPane, VaultVerseIndexer und highlightWriter brauchen.
 */
import { El } from "./fakedom";
import { load as yamlLoad } from "js-yaml";
export class TFile { path = ""; basename = ""; extension = "md"; stat = { mtime: 0 }; }
export class TFolder {}
export class Notice { constructor(public msg?: unknown) { (globalThis as any).__notices ??= []; (globalThis as any).__notices.push(msg); } }
export class Modal { constructor(public app?: unknown) {} }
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
  registerDomEvent() {}
  registerEvent() {}
  registerInterval() {}
}
export const MarkdownRenderer = {
  // Für die Belegtests genügt: der Text landet im Element.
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
export class Setting {}
export const MarkdownView = class {};
export const Platform = { isMobile: false };
export function setIcon(_el: unknown, _n: string) {}
export function normalizePath(p: string) { return p.normalize("NFC"); }
export function parseYaml(s: string): unknown { return yamlLoad(s); }
export type EventRef = unknown;
export type App = any;
export type WorkspaceLeaf = any;
export type FuzzyMatch<T> = { item: T };
