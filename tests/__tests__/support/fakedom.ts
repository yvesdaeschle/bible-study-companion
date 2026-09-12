/**
 * An element modelling exactly the DOM helpers the views use.
 *
 * Enough to check *what* is built and in what order — not how it looks. The
 * order was precisely the gap.
 */
/** Minimal element modelling exactly the Obsidian DOM helpers StudyPane uses. */
export class El {
  children: El[] = [];
  parent: El | null = null;
  cls = "";
  text = "";
  tag: string;
  dataset: Record<string, string> = {};
  // Enough `style` to set CSS variables — the grid does that for the column
  // width.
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
  // What a <textarea> brings along — inline editing touches it.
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
  /** Is `k` inside this subtree? The menu asks before it closes. */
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
   * Registered listeners, by event name.
   *
   * `addEventListener` used to be an empty dummy, so everything hanging off an
   * event — Enter in the book grid, the quick-insert modal's shortcuts,
   * dropping onto the media area — could only be simulated, not fired. A test
   * that rebuilds the callback itself checks its own reconstruction.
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
  /** Fires an event. `preventDefault` and `stopPropagation` are included. */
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
   * The document this element belongs to.
   *
   * The views ask for it rather than hard-wiring `document` and `window`:
   * Obsidian can be popped out into its own window, and selection, timers and
   * the context menu then belong there.
   */
  get ownerDocument(): any {
    return doc;
  }
  /** Every section heading in the tree. */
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

/** A window boiled down to what the views actually use. */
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

/** The matching document. `body` takes the context menu. */
const doc: any = {
  body: new El("body"),
  defaultView: win,
  addEventListener() {},
  removeEventListener() {},
};

export { win as fakeFenster, doc as fakeDokument };

/*
 * Obsidian runs in Electron's renderer, so the adapters use `window.setTimeout`
 * and `window.clearTimeout` throughout. In the Node run there is no `window` —
 * and while this was missing, every debounced path was unreachable by any
 * test. The rename bug sat in exactly that place.
 */
(globalThis as any).window ??= globalThis;

// Obsidian adds `createDiv`/`createEl`/`createFragment` globally on document.
// For these tests a standalone element is enough.
(globalThis as any).createDiv = (o?: any) => {
  const e = new El("div", o?.cls ?? "");
  if (o?.text) e.text = o.text;
  return e;
};
