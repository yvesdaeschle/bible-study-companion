import type { ScriptureRef } from "./types";
import { formatRef, parseReference } from "./referenceParser";

/**
 * Löst ein Wikilink-Ziel auf eine Bibelstelle auf.
 * Unterstützt reine Referenzen ("1. Mose 49#14"), Kurznamen ("1Mo 49:14"),
 * sowie relative und absolute Pfade ("01 1. Mose/1. Mose 49.md#14").
 */
export function parseBibleLink(linktext: string): ScriptureRef | null {
  if (!linktext || !linktext.trim()) return null;
  const bereinigt = linktext.trim();

  // Reine Anker (#anker) ohne Zieldatei überspringen
  if (bereinigt.startsWith("#")) return null;

  // Zerlege in Pfad- und Anker-Teil
  const [pfadTeil, anker] = bereinigt.split("#");
  const dateiname = pfadTeil.split("/").pop()?.replace(/\.md$/i, "")?.trim() ?? pfadTeil.trim();

  // 1. Versuch: Mit Dateiname und Anker (z. B. "1. Mose 49#14" oder "01 1. Mose/1. Mose 49.md#14")
  if (anker) {
    const mitAnker = parseReference(`${dateiname}#${anker}`);
    if (mitAnker) return mitAnker;
  }

  // 2. Versuch: Dateiname als Kapitel (z. B. "1. Mose 49" oder "Epheser 4")
  const ohneAnker = parseReference(dateiname);
  if (ohneAnker) return ohneAnker;

  // 3. Versuch: Direkte Referenz (z. B. "1Mo 49:14")
  return parseReference(bereinigt);
}

/**
 * Durchsucht einen Markdown-Text nach Bibelstellen-Wikilinks ohne Pipe-Alias
 * und ergänzt den Kurznamen (z. B. `[[1. Mose 49#14]]` -> `[[1. Mose 49#14|1Mo 49:14]]`).
 *
 * Schützt Codeblöcke und Inline-Code vor Änderungen.
 * Lässt Einbettungen (`![[...]]`) und Links mit bestehender Pipe unangetastet.
 */
export function addPipesToMarkdown(markdown: string): { updated: string; replacements: number } {
  if (!markdown) return { updated: "", replacements: 0 };

  let replacements = 0;

  // 1. Codeblöcke und Inline-Code temporär schützen
  const codeBloecke: string[] = [];
  const placeholder = (idx: number) => `\u0000BSC_CODE_${idx}\u0000`;

  // Fenced Code Blocks: ```...``` oder ~~~...~~~
  let text = markdown.replace(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g, (match) => {
    const idx = codeBloecke.length;
    codeBloecke.push(match);
    return placeholder(idx);
  });

  // Inline Code: `...`
  text = text.replace(/(`[^`\n]+`)/g, (match) => {
    const idx = codeBloecke.length;
    codeBloecke.push(match);
    return placeholder(idx);
  });

  // 2. Wikilinks ohne Pipe finden: [[target]] aber NICHT ![[target]]
  text = text.replace(/(?<!\!)\[\[([^\[\]\|\n]+)\]\]/g, (ganzerMatch, inhalt: string) => {
    const ziel = inhalt.trim();
    const ref = parseBibleLink(ziel);
    if (!ref) return ganzerMatch;

    const kurzname = formatRef(ref, true);
    // Falls das Ziel bereits exakt dem Kurznamen entspricht, nichts ändern
    if (ziel === kurzname) return ganzerMatch;

    replacements++;
    return `[[${ziel}|${kurzname}]]`;
  });

  // 3. Codeblöcke wiederherstellen
  text = text.replace(/\u0000BSC_CODE_(\d+)\u0000/g, (_, idxStr) => {
    const idx = Number(idxStr);
    return codeBloecke[idx] ?? "";
  });

  return { updated: text, replacements };
}
