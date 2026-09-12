/**
 * Obsidian, eingedampft auf das, was die Adapter tatsächlich anfassen.
 *
 * Der obsidianfreie Kern war richtig — aber er hat den Blick darauf verstellt,
 * dass die Adapter sehr wohl prüfbar sind, wenn man Obsidian auf ein paar
 * Dutzend Zeilen eindampft. Jeder Fehler, der Daten kosten konnte, sass in
 * views/ und indexers/ und war deshalb from keinem Test gesehen worden.
 *
 * Ausdrücklich keine Nachbildung der echten API: hier steht nur, was
 * BibleReaderView, StudyPane, VaultVerseIndexer und highlightWriter brauchen.
 */
import { El } from "./fakedom";
import { load as yamlLoad } from "js-yaml";
import { StateField } from "@codemirror/state";
export class TFile { path = ""; basename = ""; extension = "md"; stat = { mtime: 0 }; }
export class TFolder {}
export class Notice { constructor(public msg?: unknown) { (globalThis as any).__notices ??= []; (globalThis as any).__notices.push(msg); } }
/**
 * Ein Modal, so weit eingedampft, dass sich der Ablauf prüfen lässt:
 * öffnen, den Inhalt aufbauen, einen Knopf drücken, schliessen.
 *
 * `__offeneModals` hält die geöffneten fest — damit kann ein Test sehen, ob
 * überhaupt gefragt wurde, und die Antwort geben.
 */
export class Modal {
  contentEl = new El();
  modalEl = new El();
  constructor(public app?: unknown) {}
  open() {
    ((globalThis as any).__offeneModals ??= []).push(this);
    (this as any).onOpen?.();
  }
  close() {
    const offen = (globalThis as any).__offeneModals as Modal[] | undefined;
    const i = offen?.indexOf(this) ?? -1;
    if (i >= 0) offen!.splice(i, 1);
    (this as any).onClose?.();
  }
}

/** Ein Knopf, wie ihn `Setting.addButton` durchreicht. */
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
   * Was diese Komponente an DOM-Ereignissen angemeldet hat.
   *
   * Vorher eine clear Attrappe. Damit war nicht prüfbar, *woran* eine Ansicht
   * hängt — und genau das war der Fehler auf Mobilgeräten: das Auswahlmenü
   * hing allein an `mouseup`, das dort beim Markieren nie kommt.
   */
  domEreignisse: { target: unknown; typ: string; callback?: (e: any) => void }[] = [];
  registerDomEvent(target: unknown, typ: string, callback?: (e: any) => void) {
    this.domEreignisse.push({ target, typ, callback });
  }
  /** Löst einen angemeldeten Zuhörer aus — für Gesten und Tastendrücke. */
  feuereDomEreignis(typ: string, event: unknown) {
    for (const e of this.domEreignisse) if (e.typ === typ) e.callback?.(event);
  }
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
export class Setting {
  /** Alle Knöpfe dieser Zeile, in der Reihenfolge des Aufbaus. */
  knoepfe: ButtonComponent[] = [];
  constructor(public container?: unknown) {}
  setName(_n: string) { return this; }
  setDesc(_d: string) { return this; }
  setHeading() { return this; }
  addButton(aufbau: (k: ButtonComponent) => unknown) {
    const button = new ButtonComponent();
    this.knoepfe.push(button);
    ((globalThis as any).__knoepfe ??= []).push(button);
    aufbau(button);
    return this;
  }
}
export const MarkdownView = class {};
export const Platform = { isMobile: false };
export function setIcon(_el: unknown, _n: string) {}
export function normalizePath(p: string) { return p.normalize("NFC"); }
export function parseYaml(s: string): unknown { return yamlLoad(s); }
/**
 * Obsidians Kennzeichen für die Live-Vorschau.
 *
 * Ein echtes StateField, kein Platzhalter: nur so lässt sich
 * editor/livePreviewEmbeds.ts überhaupt in einen EditorState hängen. Solange
 * hier nichts stand, war ausgerechnet die einzige Datei mit einem harten
 * Laufzeitfehler die einzige, die kein Test laden konnte.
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
