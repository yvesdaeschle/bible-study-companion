import type { HighlightColor, HighlightSegment } from "./types";

/**
 * Liest und schreibt Textmarkierungen im Format `==🔴 Text==`.
 *
 * Dies ist die einzige Stelle im Plugin, die das Markierungsformat kennt.
 * Liefert Obsidian eines Tages native Farbmarkierungen, wird hier getauscht
 * und der Migrationsbefehl über Resources/Bibel/ laufen gelassen — Reader,
 * Menüs und Studienbereich bleiben unberührt.
 *
 * Zwei Dinge sind hier nicht verhandelbar:
 *
 * 1. Alle Ausdrücke tragen das `u`-Flag und die Emoji stehen als Codepunkte.
 *    Ohne `u` behandelt JavaScript ein Emoji als zwei einzelne Surrogate;
 *    eine Zeichenklasse trifft dann eine halbe Hälfte und zerstört das
 *    Zeichen beim Zurückschreiben. Genau das ist im Prototyp passiert.
 *
 * 2. Ein `==Text==` ohne Emoji bleibt beim Serialisieren ohne Emoji. Im Vault
 *    gibt es bereits from Hand gesetzte Markierungen; die dürfen durch einen
 *    Lesevorgang nicht stillschweigend umgeschrieben werden.
 */

export const COLOR_EMOJI: Record<HighlightColor, string> = {
  gelb: "\u{1F7E1}", // 🟡
  gruen: "\u{1F7E2}", // 🟢
  blau: "\u{1F535}", // 🔵
  lila: "\u{1F7E3}", // 🟣
  orange: "\u{1F7E0}", // 🟠
  rot: "\u{1F534}", // 🔴
};

const EMOJI_ZU_FARBE = new Map<string, HighlightColor>(
  (Object.entries(COLOR_EMOJI) as [HighlightColor, string][]).map(([color, emoji]) => [
    emoji,
    color,
  ]),
);

/** Farbe ohne eigenes Emoji — so werden Alt-Markierungen gelesen. */
export const FALLBACK_COLOR: HighlightColor = "gelb";

/** Ein Markierungspaar. Der Inhalt wird genügsam gelesen, damit `a==b==c==d` clean zerfällt. */
const MARKIERUNG = /==([\s\S]*?)==/gu;

/** Führendes Farbemoji samt folgenden Leerzeichen. */
const FUEHRENDES_EMOJI = new RegExp(
  `^(${Object.values(COLOR_EMOJI).join("|")})[ \\t]*`,
  "u",
);

/**
 * Zerlegt Verstext in markierte und unmarkierte Abschnitte.
 *
 * Unmarkierter Text bekommt kein `color`. Eine Markierung ohne Emoji
 * bekommt `color: "gelb"` und `implicitColor: true`.
 */
export function parse(markdown: string): HighlightSegment[] {
  const segments: HighlightSegment[] = [];
  if (!markdown) return segments;

  MARKIERUNG.lastIndex = 0;
  let zuletzt = 0;
  let treffer: RegExpExecArray | null;

  while ((treffer = MARKIERUNG.exec(markdown)) !== null) {
    if (treffer.index > zuletzt) {
      segments.push({ text: markdown.slice(zuletzt, treffer.index) });
    }

    const content = treffer[1];
    const emojiTreffer = FUEHRENDES_EMOJI.exec(content);

    if (emojiTreffer) {
      segments.push({
        text: content.slice(emojiTreffer[0].length),
        color: EMOJI_ZU_FARBE.get(emojiTreffer[1]) ?? FALLBACK_COLOR,
      });
    } else {
      segments.push({ text: content, color: FALLBACK_COLOR, implicitColor: true });
    }

    zuletzt = MARKIERUNG.lastIndex;
  }

  if (zuletzt < markdown.length) {
    segments.push({ text: markdown.slice(zuletzt) });
  }
  return segments;
}

/** Baut aus Abschnitten wieder Markdown — das, was in der Datei landet. */
export function serialize(segments: HighlightSegment[]): string {
  return segments
    .map((segment) => {
      if (!segment.color) return segment.text;
      if (segment.implicitColor) return `==${segment.text}==`;
      return `==${COLOR_EMOJI[segment.color]} ${segment.text}==`;
    })
    .join("");
}

/**
 * Reiner Text ohne jede Auszeichnung.
 *
 * Grundlage für Kopieren, Zitate, Einbettungen und die Vorschau — überall
 * dort darf weder `==` noch ein Farbemoji auftauchen.
 */
export function plain(markdown: string): string {
  return parse(markdown)
    .map((segment) => segment.text)
    .join("");
}

/** Wickelt Text in eine Markierung der gewünschten Farbe. */
export function wrap(text: string, color: HighlightColor): string {
  return `==${COLOR_EMOJI[color]} ${text}==`;
}

/** Enthält der Text überhaupt eine Markierung? */
export function hasHighlight(markdown: string): boolean {
  return parse(markdown).some((segment) => segment.color !== undefined);
}
