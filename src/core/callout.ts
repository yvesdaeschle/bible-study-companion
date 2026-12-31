import { parseEmbedTarget } from "./embedParser";

export function parseScriptureCallout(type: string, title: string, body: string) {
  if (type !== "bibel" && type !== "b" && type !== "lesen") return null;
  const label = title.trim();
  const implicit = !label || label.toLowerCase() === type;
  if (!implicit && body.trim()) return null;
  const text = (implicit ? body : label).trim();
  const prefix = /^(?:lies|read)\s+/i.exec(text)?.[0];
  const citation = text.slice(prefix?.length ?? 0);
  // Only a bare citation. The embed parser also accepts aliases and markup.
  if (!/^[\p{L}\p{M}\d .,:#\u00a0\u202f\u2009\u2010-\u2014−-]+$/u.test(citation)) return null;
  const ref = parseEmbedTarget(citation);
  if (!ref) return null;
  return { ref, reading: type === "lesen" || !!prefix };
}
