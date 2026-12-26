import { Notice } from "obsidian";
import { announce } from "./announce";

/** The system's usual errors, in the words a reader understands. */
const KNOWN: [RegExp, string][] = [
  [/\bENOENT\b|no such file|not found|does not exist/i, "Datei oder Ordner fehlt"],
  [/\bEACCES\b|\bEPERM\b|permission denied|operation not permitted|read-only/i, "keine Schreibrechte"],
  [/\bENOSPC\b|no space left/i, "kein Speicherplatz mehr"],
  [/already exists|\bEEXIST\b/i, "Ordner oder Datei gibt es schon"],
  [/\bEBUSY\b|resource busy|locked/i, "die Datei ist gerade in Gebrauch"],
];

/** Words that mark a message as English, so it is not shown as the reason. */
const ENGLISH = /\b(the|is|are|was|not|no|cannot|could|failed|error|unexpected|invalid|undefined|null|happened)\b/i;
/**
 * Marks of a German message, asked first: „was“ (Was tun), „null“ and „no“
 * stand in German text too, and the scripts' own German messages became
 * „unbekannter Fehler“ (critique 5.13).
 */
const GERMAN = /[äöüßÄÖÜ„“]|\b(der|die|das|und|nicht|ist|wurde|wurden|kein|keine|eine|Was tun)\b/i;

/**
 * Why something failed, for the person reading the notice.
 *
 * Obsidian and the system speak English („ENOENT: no such file…“, „File already
 * exists.“), and that text used to stand after „Grund:“ as it came. The usual
 * ones are said in German; other English text becomes „unbekannter Fehler“ and
 * goes to the console instead. A German message — the plugin's own — passes.
 */
export function errorReason(error: unknown): string {
  let rawMessage: string;
  if (error instanceof Error) {
    rawMessage = error.message;
  } else if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    rawMessage = error.message;
  } else {
    rawMessage = String(error);
  }
  const text = rawMessage.trim();
  if (!text) return "unbekannter Fehler";
  // Judged by its words: a path in it („Notes/the plan“, „locked.md“) says nothing about the cause.
  const words = text.replace(/\S*[/\\]\S*|\S+\.md\b/g, " ");
  const known = KNOWN.find(([pattern]) => pattern.test(words));
  if (known) return known[1];
  if (!GERMAN.test(words) && ENGLISH.test(words)) {
    console.warn("[Bible Study Companion]", text);
    return "unbekannter Fehler";
  }
  return text;
}

/**
 * A failure message in three parts: what did not work, why, and what to do
 * next. State "nothing changed" in `what` only where the failing step is the
 * one that would have written. The full error goes to the console.
 */
export function failureNotice(what: string, error: unknown, next: string): Notice {
  console.warn("[Bible Study Companion]", what, error);
  // Obsidian's notices are no live region: a failure said to the eye only.
  announce(`${what} ${next}`);
  // Stays until clicked (E21): a failure that vanishes after ten seconds is
  // missed by whoever looked away. Repeating failures are throttled where they arise.
  return new Notice(`${what}\nGrund: ${errorReason(error)}\n${next}`, 0);
}
