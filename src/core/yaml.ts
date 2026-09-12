/**
 * Werte in YAML write.
 *
 * An zwei Stellen schreibt das Plugin YAML from Hand: in den Medien-Index und
 * in die Frontmatter einer neuen Versnotiz. Beide brauchen dieselbe Regel,
 * und beide haben sie einmal unvollständig gehabt — der Medien-Index liess
 * den Rückstrich stehen, die Versnotiz maskierte nur das Anführungszeichen.
 * Darum steht sie hier, einmal, mit Tests.
 */

/**
 * Setzt Anführungszeichen um einen Wert und maskiert, was darin nicht
 * unmaskiert stehen darf.
 *
 * Doppelt zitiert, weil das die einzige YAML-Form ist, in der sich everything
 * ausdrücken lässt: Doppelpunkte, Anführungszeichen, Rückstriche und
 * Zeilenumbrüche. Ein Zeilenumbruch im Wert würde die Zeile sonst beenden und
 * die Frontmatter zerlegen.
 */
export function zitiere(value: string): string {
  const maskiert = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
  return `"${maskiert}"`;
}

/**
 * Entfernt umschliessende Anführungszeichen.
 *
 * Die Maskierung muss genau die Umkehrung from `zitiere` sein — auch für den
 * Rückstrich. Wurde er stehen gelassen, kam ein Pfad anders zurück, als er
 * hineingeschrieben wurde; die Dublettenprüfung traf ihn dann nicht mehr und
 * dieselbe Datei landete ein zweites Mal im Index.
 */
export function strip(value: string): string {
  const trimmed = value.trim();
  const double = trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length > 1;
  const single = trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length > 1;
  if (!double && !single) return trimmed;

  const inner = trimmed.slice(1, -1);
  // Einfach zitiert kennt YAML keine Rückstrich-Maskierung; dort steht `''`
  // für ein Anführungszeichen.
  if (single) return inner.replace(/''/g, "'");

  return inner.replace(/\\(["\\rnt])/g, (_whole, char: string) => {
    if (char === "r") return "\r";
    if (char === "n") return "\n";
    if (char === "t") return "\t";
    return char;
  });
}
