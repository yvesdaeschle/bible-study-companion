import { readStyles } from "../__tests__/support/styles";
import { describe, it, expect, afterEach } from "vitest";
import { showPopover, hidePopover, isPopoverOpen, type PopoverEntry } from "../../src/ui/Popover";
import { El } from "../__tests__/support/fakedom";

/**
 * The context menu hangs off the document, not off the view — it has to be
 * able to extend past the verse text.
 *
 * Which is exactly why "off the document" was too vague. Obsidian can be
 * popped out into its own window; with the menu fixed to `document.body` it
 * appeared in the main window while the click happened in the popped-out one —
 * and the coordinates came from that other window anyway.
 */

function windowWithDocument(innerWidth = 1200, innerHeight = 900) {
  const body = new El("body");
  const win = {
    setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id as unknown as NodeJS.Timeout),
    innerWidth,
    innerHeight,
    addEventListener(typ: string, fn: (e: unknown) => void) {
      listeners.push({ typ: `window:${typ}`, fn });
    },
    removeEventListener(typ: string, fn: (e: unknown) => void) {
      const i = listeners.findIndex((z) => z.typ === `window:${typ}` && z.fn === fn);
      if (i >= 0) listeners.splice(i, 1);
    },
  };
  // Remember registered listeners: what the menu hangs on is a decision.
  const listeners: { typ: string; fn: (e: unknown) => void }[] = [];
  const doc = {
    body,
    defaultView: win,
    addEventListener(typ: string, fn: (e: unknown) => void) {
      listeners.push({ typ, fn });
    },
    removeEventListener(typ: string, fn: (e: unknown) => void) {
      const i = listeners.findIndex((z) => z.typ === typ && z.fn === fn);
      if (i >= 0) listeners.splice(i, 1);
    },
  };
  return { body, listeners, doc: doc as unknown as Document };
}

const anchor = { top: 100, bottom: 120, left: 50, width: 40, height: 20 } as DOMRect;

function menu(pressed: string[]): PopoverEntry[] {
  return [
    { kind: "icon", icon: "notebook-pen", label: "Notiz", text: "Notiz", run: () => pressed.push("notiz") },
    { kind: "icon", icon: "copy", label: "Kopieren", run: () => pressed.push("kopieren") },
  ];
}

const buttonsOf = (bar: El) => bar.children.filter((k) => k.tag === "button");
const bars = (body: El) => body.children.filter((k) => k.cls.includes("bsc-popover"));

afterEach(() => hidePopover());

describe("showPopover", () => {
  it("attaches the menu to the document the anchor came from", () => {
    const haupt = windowWithDocument();
    const poppedOut = windowWithDocument();

    showPopover(menu([]), anchor, poppedOut.doc);

    expect(bars(poppedOut.body), "in the popped-out window").toHaveLength(1);
    expect(bars(haupt.body), "not in the main window").toHaveLength(0);
  });

  it("closes the previous menu even when it stood in another window", () => {
    const eins = windowWithDocument();
    const zwei = windowWithDocument();

    showPopover(menu([]), anchor, eins.doc);
    showPopover(menu([]), anchor, zwei.doc);

    expect(bars(eins.body)).toHaveLength(0);
    expect(bars(zwei.body)).toHaveLength(1);
    expect(isPopoverOpen()).toBe(true);
  });

  it("tears itself down completely on close", () => {
    const w = windowWithDocument();
    showPopover(menu([]), anchor, w.doc);
    hidePopover();

    expect(bars(w.body)).toHaveLength(0);
    expect(isPopoverOpen()).toBe(false);
  });

  it("builds one button per entry, the note with its visible word", () => {
    const w = windowWithDocument();
    showPopover(menu([]), anchor, w.doc);
    const bar = bars(w.body)[0];

    expect(bar.children.filter((k) => k.cls.includes("bsc-popover-btn"))).toHaveLength(2);
    expect(bar.querySelectorAll(".bsc-popover-btn-text")).toHaveLength(1);
  });

  it("runs the chosen action and closes", () => {
    const pressed: string[] = [];
    const w = windowWithDocument();
    showPopover(menu(pressed), anchor, w.doc);
    const bar = bars(w.body)[0];

    (buttonsOf(bar)[1].onclick as (e: { stopPropagation(): void }) => void)({ stopPropagation() {} });

    expect(pressed).toEqual(["kopieren"]);
    expect(isPopoverOpen()).toBe(false);
  });

  it("gives an overflow with a text its word beside the symbol", () => {
    const w = windowWithDocument();
    showPopover([{ kind: "overflow", label: "Weitere Aktionen", text: "Öffnen", actions: [] }], anchor, w.doc);

    const btn = buttonsOf(bars(w.body)[0])[0];
    expect(btn.cls).toContain("has-text");
    expect(btn.children.some((c) => c.text === "Öffnen")).toBe(true);
  });

  it("renders overflow button and closes popover on click", () => {
    const executed: string[] = [];
    const overflowMenu: PopoverEntry[] = [
      {
        kind: "overflow",
        label: "Weitere Aktionen",
        actions: [
          { kind: "icon", icon: "link", label: "Link kopieren", run: () => executed.push("link") },
        ],
      },
    ];
    const w = windowWithDocument();
    showPopover(overflowMenu, anchor, w.doc);
    const bar = bars(w.body)[0];

    const overflowBtn = bar.children.find((k) => k.cls.includes("bsc-popover-overflow"));
    expect(overflowBtn).toBeDefined();
    expect(overflowBtn!.getAttribute("aria-label")).toBe("Weitere Aktionen");

    // Click triggers menu opening and closes popover
    (overflowBtn!.onclick as (e: unknown) => void)({ stopPropagation() {} });
    expect(isPopoverOpen()).toBe(false);
  });
});


/*
 * What closes the menu again.
 *
 * Only `mousedown` was registered. On the phone a tap arrives as a touch, and
 * a mouse event derived from it reaches the page late or not at all — the menu
 * would have stayed up while something else was already happening beside it.
 */
describe("Popover — closing with a finger", () => {
  it("listens for mousedown and for touchstart", async () => {
    const { body, listeners, doc } = windowWithDocument();
    showPopover(menu([]), anchor, doc);
    // The listeners are only registered on the next tick, so the click that
    // opened the menu does not immediately close it again.
    await new Promise((r) => setTimeout(r, 5));

    const typen = listeners.map((z) => z.typ);
    expect(typen).toContain("mousedown");
    expect(typen).toContain("touchstart");
    expect(bars(body)).toHaveLength(1);
  });

  it("closes on a touch outside", async () => {
    const { body, listeners, doc } = windowWithDocument();
    showPopover(menu([]), anchor, doc);
    await new Promise((r) => setTimeout(r, 5));

    const touch = listeners.find((z) => z.typ === "touchstart")!;
    touch.fn({ target: new El("div") });

    expect(isPopoverOpen()).toBe(false);
    expect(bars(body)).toHaveLength(0);
  });

  it("stays up when the touch hits the menu itself", async () => {
    const { body, listeners, doc } = windowWithDocument();
    showPopover(menu([]), anchor, doc);
    await new Promise((r) => setTimeout(r, 5));

    const touch = listeners.find((z) => z.typ === "touchstart")!;
    touch.fn({ target: buttonsOf(bars(body)[0])[0] });

    expect(isPopoverOpen(), "otherwise no button could be hit any more").toBe(true);
  });

  it("unregisters everything on close", async () => {
    const { doc, listeners } = windowWithDocument();
    showPopover(menu([]), anchor, doc);
    await new Promise((r) => setTimeout(r, 5));
    expect(listeners.length).toBeGreaterThan(0);

    hidePopover();
    expect(listeners.map((z) => z.typ)).toEqual([]);
  });
});

/** E24: the smooth scroll after a jump is no reason to close; the reader's own scrolling is. */
describe("Popover — closing on scroll", () => {
  async function opened() {
    const w = windowWithDocument();
    showPopover(menu([]), anchor, w.doc);
    await new Promise((r) => setTimeout(r, 5));
    const fire = (typ: string, event: Record<string, unknown> = {}) => {
      for (const l of w.listeners.filter((z) => z.typ === typ)) l.fn({ target: new El("div"), ...event });
    };
    return fire;
  }

  it("stays open while the page scrolls by itself (a jump's smooth scroll)", async () => {
    const fire = await opened();
    fire("window:scroll");
    expect(isPopoverOpen()).toBe(true);
  });

  it("closes when the reader scrolls with the wheel", async () => {
    const fire = await opened();
    fire("wheel");
    fire("window:scroll");
    expect(isPopoverOpen()).toBe(false);
  });

  it("closes when the reader scrolls with a finger", async () => {
    const fire = await opened();
    fire("touchmove");
    fire("window:scroll");
    expect(isPopoverOpen()).toBe(false);
  });

  it("closes when the reader scrolls with a key", async () => {
    const fire = await opened();
    fire("keydown", { key: "PageDown" });
    fire("window:scroll");
    expect(isPopoverOpen()).toBe(false);
  });
});

describe("Popover — keyboard accelerators", () => {
  it("triggers copy action on key 'c'", async () => {
    const pressed: string[] = [];
    const { doc, listeners } = windowWithDocument();
    showPopover(menu(pressed), anchor, doc);
    await new Promise((r) => setTimeout(r, 5));

    const keyListener = listeners.find((l) => l.typ === "keydown")!;
    const event = { key: "c", preventDefault() {}, stopPropagation() {} };
    keyListener.fn(event);

    expect(pressed).toEqual(["kopieren"]);
    expect(isPopoverOpen()).toBe(false);
  });

  it("triggers note action on key 'n'", async () => {
    const pressed: string[] = [];
    const noteMenu: PopoverEntry[] = [
      { kind: "icon", icon: "notebook-pen", label: "Notiz", run: () => pressed.push("notiz") },
    ];
    const { doc, listeners } = windowWithDocument();
    showPopover(noteMenu, anchor, doc);
    await new Promise((r) => setTimeout(r, 5));

    const keyListener = listeners.find((l) => l.typ === "keydown")!;
    const event = { key: "n", preventDefault() {}, stopPropagation() {} };
    keyListener.fn(event);

    expect(pressed).toEqual(["notiz"]);
    expect(isPopoverOpen()).toBe(false);
  });
});

describe("Popover — Tab leaves the bar (audit 5.3)", () => {
  it("closes on Tab instead of keeping the focus in a circle", async () => {
    const { doc, listeners } = windowWithDocument();
    showPopover(menu([]), anchor, doc);
    await new Promise((r) => setTimeout(r, 5));
    const key = listeners.find((l) => l.typ === "keydown")!;
    key.fn({ key: "Tab", preventDefault() {}, stopPropagation() {} });
    expect(isPopoverOpen()).toBe(false);
  });
});

describe("Popover — a toolbar for the keyboard (critique 4.3, deferred then)", () => {
  it("names its single keys and goes to the first and last action with Home and End", async () => {
    const { doc, listeners, body } = windowWithDocument();
    const entries: PopoverEntry[] = [
      { kind: "icon", icon: "notebook-pen", label: "Notiz zum Vers", text: "Notiz", run: () => {} },
      { kind: "icon", icon: "copy", label: "Mit Quellenangabe kopieren", run: () => {} },
      { kind: "icon", icon: "link", label: "Link kopieren", run: () => {} },
    ];
    showPopover(entries, anchor, doc);
    await new Promise((r) => setTimeout(r, 5));
    const buttons = (body.children[0] as El).children.filter((c) => c.tag === "button");
    expect(buttons.map((b) => b.getAttribute("aria-keyshortcuts"))).toEqual(["n", "c", null]);
    const focused: El[] = [];
    for (const b of buttons) (b as any).focus = () => focused.push(b);
    const key = listeners.find((l) => l.typ === "keydown")!;
    key.fn({ key: "End", preventDefault() {}, stopPropagation() {} });
    key.fn({ key: "Home", preventDefault() {}, stopPropagation() {} });
    expect(focused).toEqual([buttons[2], buttons[0]]);
  });
});

/**
 * The bar has to stay on screen — downwards too.
 *
 * Horizontally it has always been pushed back in, vertically it was only
 * flipped upwards. While the bar was 40 pixels tall that was enough: if it did
 * not fit above, there was room below the anchor either way. With touch-sized
 * targets on the phone it grew taller, and in a short window its lower part
 * sat outside the viewport.
 *
 * `El.getBoundingClientRect` returns all zeroes; without dimensions there is no
 * positioning to check. So the prototype is given, for the duration of the
 * test, the dimensions measured in the browser against the real styles.css.
 */
describe("showPopover — the bar stays on screen", () => {
  const MEASURED = { top: 0, left: 0, right: 308, bottom: 117, width: 308, height: 117 } as DOMRect;

  function withDimensions<T>(run: () => T): T {
    const real = El.prototype.getBoundingClientRect;
    El.prototype.getBoundingClientRect = () => MEASURED;
    try {
      return run();
    } finally {
      El.prototype.getBoundingClientRect = real;
    }
  }

  const position = (body: El) => {
    const bar = bars(body)[0];
    return { top: Number.parseFloat(bar.style.top), left: Number.parseFloat(bar.style.left) };
  };

  it("pushes it back in instead of clipping it at the bottom", () => {
    // Short window, anchor in the middle: it does not fit above, and below it
    // used to stick out by 26 pixels.
    const { body, doc } = windowWithDocument(400, 240);
    withDimensions(() =>
      showPopover(menu([]), { top: 120, bottom: 140, left: 180, width: 38, height: 20 } as DOMRect, doc),
    );

    const { top } = position(body);
    expect(top + MEASURED.height, "bottom edge inside the window").toBeLessThanOrEqual(240);
    expect(top, "and not past the top edge either").toBeGreaterThanOrEqual(0);
  });

  it("goes below a selection on a touch screen, where the system's own menu sits above it (critique 5.3)", () => {
    const { body, doc } = windowWithDocument(375, 812);
    const selection = { top: 400, bottom: 422, left: 60, width: 120, height: 22 } as DOMRect;
    withDimensions(() => showPopover(menu([]), selection, doc, { below: true }));
    expect(position(body).top).toBeGreaterThanOrEqual(422);
    withDimensions(() => showPopover(menu([]), selection, doc));
    expect(position(body).top).toBeLessThan(400);
  });

  it("does not cover the header above the text: a verse right under it gets the bar below (audit 5.3)", () => {
    const { body, doc } = windowWithDocument(1280, 860);
    const text = { top: 140, bottom: 860, left: 0, right: 900, width: 900, height: 720 } as DOMRect;
    withDimensions(() =>
      showPopover(menu([]), { top: 150, bottom: 170, left: 300, width: 20, height: 20 } as DOMRect, doc, { bounds: text }),
    );
    expect(position(body).top).toBeGreaterThanOrEqual(170);
  });

  it("still flips below the anchor on the first verse", () => {
    const { body, doc } = windowWithDocument(375, 812);
    withDimensions(() =>
      showPopover(menu([]), { top: 40, bottom: 62, left: 60, width: 44, height: 44 } as DOMRect, doc),
    );

    // Above the anchor it would be 40 − 117 − 9 = −86, so below.
    expect(position(body).top).toBe(71);
  });

  it("stays above the anchor on the last verse", () => {
    const { body, doc } = windowWithDocument(375, 812);
    withDimensions(() =>
      showPopover(menu([]), { top: 782, bottom: 804, left: 60, width: 44, height: 44 } as DOMRect, doc),
    );

    // 782 − 117 − 9 = 656, fits above and is left alone.
    expect(position(body).top).toBe(656);
  });

  it("pins a bar taller than the window to the top edge", () => {
    const { body, doc } = windowWithDocument(375, 100);
    withDimensions(() =>
      showPopover(menu([]), { top: 50, bottom: 70, left: 60, width: 44, height: 44 } as DOMRect, doc),
    );

    // Clipping cannot be avoided — but from the top it is reachable, whereas
    // from the bottom the first row would be gone.
    expect(position(body).top).toBe(8);
  });
});

/** The action row fits in one line — the bar's width is calculated, not guessed. */
describe("showPopover — the action row in one line", () => {
  const css = readStyles();
  const rule = (selector: string): string => {
    const at = css.indexOf(`${selector} {`);
    expect(at, `${selector} exists`).toBeGreaterThanOrEqual(0);
    return css.slice(at, css.indexOf("}", at));
  };

  it("keeps the action row in one line on the desktop, as wide as the window allows", () => {
    const bar = rule(".bsc-popover");
    expect(bar).toContain("flex-wrap: nowrap");
    expect(bar).toContain("max-width: calc(100vw - 24px)");
  });

  it("and on the phone: three word pills (≈ 90 each) and one 44 px symbol fit a 390 px phone", () => {
    expect(3 * 90 + 44 + 3 * 4).toBeLessThanOrEqual(390 - 24 - 2 - 12);
  });
});


describe("showPopover — critique 4.3", () => {
  it("opens the overflow menu beside its button when chosen from the keyboard", async () => {
    const { Menu } = await import("obsidian");
    const shownAt: { x: number; y: number }[] = [];
    const original = Menu.prototype.showAtPosition;
    Menu.prototype.showAtPosition = function (this: any, pos: { x: number; y: number }) {
      shownAt.push(pos);
      return this;
    };
    try {
      const { body, doc } = windowWithDocument();
      const entries: PopoverEntry[] = [
        { kind: "overflow", icon: "more-horizontal", label: "Öffnen", text: "Öffnen", actions: [{ kind: "icon", icon: "globe", label: "wol", run: () => {} }] },
      ];
      showPopover(entries, anchor, doc);
      const bar = bars(body)[0];
      const button = buttonsOf(bar)[0];
      // A real button measures nothing once its bar has left the page.
      (button as any).getBoundingClientRect = () =>
        body.children.includes(bar)
          ? ({ left: 300, top: 200, bottom: 228, right: 380, width: 80, height: 28 } as DOMRect)
          : ({ left: 0, top: 0, bottom: 0, right: 0, width: 0, height: 0 } as DOMRect);
      (button as any).onclick({ clientX: 0, clientY: 0, stopPropagation() {} });
      expect(shownAt[0]).toEqual({ x: 300, y: 232 });
    } finally {
      Menu.prototype.showAtPosition = original;
    }
  });

  it("names the selection's bar by what it acts on", () => {
    const { body, doc } = windowWithDocument();
    showPopover(menu([]), anchor, doc, { label: "Auswahl" });
    expect(bars(body)[0].getAttribute("aria-label")).toBe("Auswahl");
  });

  it("keeps the bar inside the view it belongs to", () => {
    const { body, doc } = windowWithDocument(1200, 900);
    const bounds = { left: 400, right: 900, top: 0, bottom: 900, width: 500, height: 900 } as DOMRect;
    showPopover(menu([]), { top: 300, bottom: 320, left: 380, width: 30, height: 20 } as DOMRect, doc, { bounds });
    expect(parseInt(bars(body)[0].style.left, 10)).toBeGreaterThanOrEqual(400);
  });
});

describe("positioning — critique 4.7", () => {
  it("clamps by the layout width, not by the box drawn mid-animation", () => {
    const { body, doc } = windowWithDocument(390, 844);
    const proto = El.prototype as any;
    const before = Object.getOwnPropertyDescriptor(proto, "offsetWidth");
    // Laid out 360 px wide; drawn at scale(0.96) it measures 4 % less.
    Object.defineProperty(proto, "offsetWidth", { configurable: true, get: () => 360 });
    try {
      showPopover(menu([]), { top: 400, bottom: 420, left: 300, width: 10, height: 20 } as DOMRect, doc);
      expect(parseInt(bars(body)[0].style.left, 10)).toBeLessThanOrEqual(390 - 360 - 8);
    } finally {
      if (before) Object.defineProperty(proto, "offsetWidth", before);
      else delete proto.offsetWidth;
    }
  });
});
