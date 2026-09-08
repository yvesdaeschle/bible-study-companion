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
  style: Record<string, string> = {};
  onclick: unknown = null;
  constructor(tag = "div", cls = "") { this.tag = tag; this.cls = cls; }
  private add(tag: string, o?: any): El {
    const kind = new El(tag, o?.cls ?? "");
    if (o?.text) kind.text = o.text;
    kind.parent = this;
    this.children.push(kind);
    return kind;
  }
  get childNodes(): El[] { return [...this.children]; }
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
  setText(t: string) { this.text = t; }
  addClass(c: string) { this.cls += " " + c; }
  removeClass(_c: string) {}
  toggleClass(_c: string, _b: boolean) {}
  hasClass(_c: string) { return false; }
  setAttribute() {}
  addEventListener() {}
  /** Alle Abschnittsüberschriften im Baum. */
  abschnitte(): string[] {
    const out: string[] = [];
    const gehe = (e: El) => {
      if (e.cls.includes("bsc-section-head")) {
        out.push(e.children.map((k) => k.text).filter(Boolean).join(" "));
      }
      e.children.forEach(gehe);
    };
    gehe(this);
    return out;
  }
}

// Obsidian ergänzt `createDiv`/`createEl`/`createFragment` global am document.
// Für die Belegtests reicht ein freistehendes Element.
(globalThis as any).createDiv = (o?: any) => {
  const e = new El("div", o?.cls ?? "");
  if (o?.text) e.text = o.text;
  return e;
};
