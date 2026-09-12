/**
 * Ein Element, das genau die DOM-Helfer nachbildet, die die Ansichten benutzen.
 *
 * Reicht, um zu prüfen, *was* aufgebaut wird und in welcher Reihenfolge —
 * nicht, wie es aussieht. Genau das war die Lücke: die Reihenfolge.
 */
/** Minimales Element, das genau die Obsidian-DOM-Helfer nachbildet, die StudyPane benutzt. */
export class El {
  children: El[] = [];
  parent: El | null = null;
  cls = "";
  text = "";
  tag: string;
  dataset: Record<string, string> = {};
  // Genug `style`, um CSS-Variablen zu setzen — das Raster tut das für die
  // Spaltenbreite.
  style: Record<string, string> & {
    setProperty(name: string, value: string): void;
    getPropertyValue(name: string): string;
  } = Object.assign(Object.create(null) as Record<string, string>, {
    setProperty(this: Record<string, string>, name: string, value: string) {
      this[name] = value;
    },
    getPropertyValue(this: Record<string, string>, name: string) {
      return this[name] ?? "";
    },
  });
  onclick: unknown = null;
  // Was ein <textarea> mitbringt — die Inline-Bearbeitung fasst es an.
  value = "";
  selectionStart = 0;
  selectionEnd = 0;
  scrollHeight = 0;
  setSelectionRange(a: number, b: number) { this.selectionStart = a; this.selectionEnd = b; }
  constructor(tag = "div", cls = "") { this.tag = tag; this.cls = cls; }
  private add(tag: string, o?: any): El {
    const kind = new El(tag, o?.cls ?? "");
    if (o?.text) kind.text = o.text;
    kind.parent = this;
    this.children.push(kind);
    return kind;
  }
  get textContent(): string {
    const childTexts = this.children.map((c) => c.textContent).filter(Boolean).join(" ");
    if (this.text && childTexts) return `${this.text} ${childTexts}`;
    return this.text || childTexts;
  }
  set textContent(val: string) {
    this.text = val;
  }
  get childNodes(): El[] { return [...this.children]; }
  /** Liegt `k` in diesem Teilbaum? Das Menü fragt danach, bevor es schliesst. */
  contains(k: El | null): boolean {
    if (!k) return false;
    if (k === this) return true;
    return this.children.some((kind) => kind.contains(k));
  }
  get firstChild(): El | null { return this.children[0] ?? null; }
  appendChild(k: El): El {
    if (k.parent) {
      const i = k.parent.children.indexOf(k);
      if (i >= 0) k.parent.children.splice(i, 1);
    }
    k.parent = this;
    this.children.push(k);
    return k;
  }
  replaceChildren(...kinder: El[]): void {
    for (const k of this.children) k.parent = null;
    this.children = [];
    for (const k of kinder) this.appendChild(k);
  }
  createDiv(o?: any) { return this.add("div", o); }
  createSpan(o?: any) { return this.add("span", o); }
  createEl(tag: string, o?: any) { return this.add(tag, o); }
  empty() { this.children = []; }
  remove() {
    const i = this.parent?.children.indexOf(this) ?? -1;
    if (i >= 0) this.parent!.children.splice(i, 1);
    this.parent = null;
  }
  setText(t: string) { this.text = t; }
  addClass(c: string) { this.cls += " " + c; }
  removeClass(_c: string) {}
  toggleClass(_c: string, _b: boolean) {}
  hasClass(_c: string) { return false; }
  setAttribute() {}

  /**
   * Angemeldete Zuhörer, nach Ereignisnamen.
   *
   * Vorher war `addEventListener` eine clear Attrappe, und everything, was an einem
   * Ereignis hängt — die Eingabetaste im Buchraster, die Tastenkürzel des
   * Quick-Insert-Modals, das Ablegen auf dem Medienbereich — liess sich nur
   * nachstellen statt auslösen. Ein Test, der den Rückruf selbst nachbaut,
   * prüft seine eigene Nachbildung.
   */
  private listeners = new Map<string, ((event: any) => void)[]>();
  addEventListener(name: string, fn: (event: any) => void) {
    const list = this.listeners.get(name) ?? [];
    list.push(fn);
    this.listeners.set(name, list);
  }
  removeEventListener(name: string, fn: (event: any) => void) {
    const list = this.listeners.get(name);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  /** Löst ein Ereignis aus. `preventDefault` und `stopPropagation` sind dabei. */
  fire(name: string, event: Record<string, unknown> = {}): void {
    const voll = {
      preventDefault() {},
      stopPropagation() {},
      target: this,
      ...event,
    };
    for (const fn of [...(this.listeners.get(name) ?? [])]) fn(voll);
  }
  dispatchEvent(evt: any): boolean {
    this.fire(evt.type, evt);
    return true;
  }
  click(): void {
    if (typeof this.onclick === "function") (this.onclick as any)({ preventDefault() {}, stopPropagation() {} });
    this.fire("click");
  }
  querySelectorAll(sel: string): El[] {
    const matches: El[] = [];
    const selectorClass = sel.startsWith(".") ? sel.slice(1) : sel.includes(".") ? sel.split(".")[1] : "";
    const selectorTag = sel.includes(".") ? sel.split(".")[0] : sel.startsWith(".") ? "" : sel;
    const walk = (k: El) => {
      let match = true;
      if (selectorTag && k.tag !== selectorTag) match = false;
      if (selectorClass && !k.cls.includes(selectorClass)) match = false;
      if (match && (selectorTag || selectorClass)) matches.push(k);
      k.children.forEach(walk);
    };
    this.children.forEach(walk);
    return matches;
  }
  querySelector(sel: string): El | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  focus() {}
  getBoundingClientRect() {
    return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 } as DOMRect;
  }
  /**
   * Das Dokument, zu dem dieses Element gehört.
   *
   * Die Ansichten fragen danach, statt `document` und `window` fest zu
   * verdrahten: Obsidian lässt sich in ein eigenes Fenster ausklappen, und
   * Auswahl, Zeitgeber und das Kontextmenü gehören dann dorthin.
   */
  get ownerDocument(): any {
    return doc;
  }
  /** Alle Abschnittsüberschriften im Baum. */
  spans(): string[] {
    const out: string[] = [];
    const walk = (e: El) => {
      if (e.cls.includes("bsc-section-head")) {
        out.push(e.children.map((k) => k.text).filter(Boolean).join(" "));
      }
      e.children.forEach(walk);
    };
    walk(this);
    return out;
  }
}

/** Ein Fenster, eingedampft auf das, was die Ansichten ofThose benutzen. */
const win: any = {
  setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms) as unknown as number,
  clearTimeout: (id: number) => clearTimeout(id as unknown as NodeJS.Timeout),
  requestAnimationFrame: (fn: () => void) => setTimeout(fn, 0) as unknown as number,
  getSelection: () => null,
  innerWidth: 1200,
  innerHeight: 900,
  addEventListener() {},
  removeEventListener() {},
  open() {},
};

/** Das zugehörige Dokument. `body` nimmt das Kontextmenü auf. */
const doc: any = {
  body: new El("body"),
  defaultView: win,
  addEventListener() {},
  removeEventListener() {},
};

export { win as fakeFenster, doc as fakeDokument };

/*
 * Obsidian läuft im Renderer from Electron; die Adapter benutzen darum
 * durchgehend `window.setTimeout` und `window.clearTimeout`. Im Node-Lauf
 * gibt es kein `window` — und solange das hier fehlte, war jeder entprellte
 * Pfad from keinem Test erreichbar. Genau dort sass der Fehler beim
 * Umbenennen.
 */
(globalThis as any).window ??= globalThis;

// Obsidian ergänzt `createDiv`/`createEl`/`createFragment` global am document.
// Für die Belegtests reicht ein freistehendes Element.
(globalThis as any).createDiv = (o?: any) => {
  const e = new El("div", o?.cls ?? "");
  if (o?.text) e.text = o.text;
  return e;
};
