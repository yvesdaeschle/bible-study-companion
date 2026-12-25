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
  scrollTop = 0;
  setSelectionRange(a: number, b: number) { this.selectionStart = a; this.selectionEnd = b; }
  constructor(tag = "div", cls = "") { this.tag = tag; this.cls = cls; }
  private add(tag: string, o?: any): El {
    const kind = new El(tag, o?.cls ?? "");
    if (o?.text) kind.text = o.text;
    if (o?.attr) {
      for (const [k, v] of Object.entries(o.attr)) {
        kind.setAttribute(k, v);
      }
    }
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
  prepend(k: El): void {
    this.appendChild(k);
    this.children.unshift(this.children.pop()!);
  }
  replaceChildren(...children2: El[]): void {
    for (const k of this.children) k.parent = null;
    this.children = [];
    for (const k of children2) this.appendChild(k);
  }
  /** Obsidian's `appendText`: a bare text node, kept here as an element without class. */
  appendText(t: string) { const k = new El("#text"); k.text = t; this.appendChild(k); }
  createDiv(o?: any) { return this.add("div", o); }
  createSpan(o?: any) { return this.add("span", o); }
  createEl(tag: string, o?: any) { return this.add(tag, o); }
  /**
   * Obsidian's `createSvg`. Strict like the real one: it adds `cls` through
   * `classList.add`, which throws on a string with a space — a list is the way
   * to give several classes.
   */
  createSvg(tag: string, o?: any) {
    if (typeof o?.cls === "string" && /\s/.test(o.cls)) {
      throw new DOMException(`The token provided ('${o.cls}') contains HTML space characters`, "InvalidCharacterError");
    }
    return this.add(tag, Array.isArray(o?.cls) ? { ...o, cls: o.cls.join(" ") } : o);
  }
  empty() { this.children = []; }
  remove() {
    const i = this.parent?.children.indexOf(this) ?? -1;
    if (i >= 0) this.parent!.children.splice(i, 1);
    this.parent = null;
  }
  setText(t: string) { this.text = t; }
  setAttr(name: string, val: unknown) { this.setAttribute(name, val); }
  /** Obsidian's show/hide helper. */
  toggle(show: boolean) { this.hidden = !show; }
  hidden = false;
  addClass(c: string) {
    const set = new Set(this.cls.split(/\s+/).filter(Boolean));
    set.add(c);
    this.cls = Array.from(set).join(" ");
  }
  removeClass(c: string) {
    const set = new Set(this.cls.split(/\s+/).filter(Boolean));
    set.delete(c);
    this.cls = Array.from(set).join(" ");
  }
  toggleClass(c: string, b?: boolean) {
    const shouldAdd = b !== undefined ? b : !this.hasClass(c);
    if (shouldAdd) this.addClass(c);
    else this.removeClass(c);
  }
  hasClass(c: string) {
    return this.cls.split(/\s+/).includes(c);
  }
  get classList() {
    return {
      contains: (c: string) => this.hasClass(c),
      add: (c: string) => this.addClass(c),
      remove: (c: string) => this.removeClass(c),
      toggle: (c: string, b?: boolean) => this.toggleClass(c, b),
    };
  }
  private attrs: Record<string, string> = {};
  /**
   * A `data-*` attribute and its `dataset` entry are one thing in a real DOM.
   * Here they are mirrored, so code that writes one and a test that reads the
   * other see the same value.
   */
  setAttribute(name: string, val: unknown) {
    this.attrs[name] = String(val);
    if (name.startsWith("data-")) this.dataset[camelCase(name.slice(5))] = String(val);
  }
  removeAttribute(name: string) {
    delete this.attrs[name];
    if (name.startsWith("data-")) delete this.dataset[camelCase(name.slice(5))];
  }
  getAttribute(name: string): string | null {
    const own = this.attrs[name];
    if (own !== undefined) return own;
    if (name.startsWith("data-")) return this.dataset[camelCase(name.slice(5))] ?? null;
    return null;
  }
  get parentElement(): El | null {
    return this.parent;
  }
  /** Does this element match a compound selector — tag, classes, attributes, no combinators? */
  matches(selector: string): boolean {
    if (selector.includes(",")) return selector.split(",").some((part) => this.matches(part.trim()));
    const attributes = [...selector.matchAll(/\[([^\]=]+)(?:=(["']?)([^\]"']*)\2)?\]/g)];
    const rest = selector.replace(/\[[^\]]*\]/g, "");
    const tag = rest.match(/^[a-z][\w-]*/i)?.[0];
    const classes = [...rest.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
    if (tag && this.tag !== tag) return false;
    const own = this.cls.split(/\s+/);
    if (!classes.every((c) => own.includes(c))) return false;
    return attributes.every(([, name, , value]) => {
      const actual = this.getAttribute(name);
      return value === undefined ? actual !== null : actual === value;
    });
  }
  /** The nearest element, this one included, that matches — as `Element.closest`. */
  closest(selector: string): El | null {
    for (let node: El | null = this; node; node = node.parent) if (node.matches(selector)) return node;
    return null;
  }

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
  async click(): Promise<void> {
    if (typeof this.onclick === "function") await (this.onclick as any)({ preventDefault() {}, stopPropagation() {} });
    this.fire("click");
  }
  querySelectorAll(sel: string): El[] {
    // A selector list: every element that matches one of its parts, in tree order.
    if (sel.includes(",")) {
      const parts = sel.split(",").map((part) => part.trim());
      const hits = new Set(parts.flatMap((part) => this.querySelectorAll(part)));
      const ordered: El[] = [];
      const visit = (k: El) => {
        if (hits.has(k)) ordered.push(k);
        k.children.forEach(visit);
      };
      this.children.forEach(visit);
      return ordered;
    }
    // A selector with an attribute is matched exactly; the looser class matching
    // below is what the older tests were written against.
    if (sel.includes("[")) {
      const found: El[] = [];
      const visit = (k: El) => {
        if (k.matches(sel)) found.push(k);
        k.children.forEach(visit);
      };
      this.children.forEach(visit);
      return found;
    }
    const matches: El[] = [];
    const selectorClass = sel.startsWith(".") ? sel.slice(1) : sel.includes(".") ? sel.split(".")[1] : "";
    const selectorTag = sel.includes(".") ? sel.split(".")[0] : sel.startsWith(".") ? "" : sel;
    const walk = (k: El) => {
      let match = true;
      if (selectorTag && k.tag !== selectorTag) match = false;
      if (selectorClass && !k.hasClass(selectorClass)) match = false;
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
  blur() {}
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

function camelCase(kebab: string): string {
  return kebab.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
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
  /** Finds a popover that a test opened: `showPopover` hangs it off the body. */
  querySelector: (selector: string) => doc.body.querySelector(selector),
};

/**
 * The fake node behind an element Obsidian's typings call `HTMLElement`.
 *
 * Under test a view's `contentEl` is an `El`, while TypeScript sees Obsidian's
 * own type. Reaching it through this keeps the fake's members (`cls`, `text`,
 * `click`, `spans`) type-checked instead of reaching for `any`.
 */
export function asFake(element: unknown): El {
  return element as El;
}

export { win as fakeWindow, doc as fakeDokument };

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
