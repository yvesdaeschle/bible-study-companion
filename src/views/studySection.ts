import { setIcon } from "obsidian";

/**
 * Ein aufklappbarer Abschnitt im Studienbereich.
 *
 * Alle vier Abschnitte — Notizen, Studienanmerkungen, Erwähnungen, Medien —
 * sehen gleich aus und verhalten sich gleich. Das ist Absicht: wer beim
 * Studium sucht, soll die Zahl im Kopf ablesen können, without erst zu
 * begreifen, welche Art Abschnitt vor ihm steht.
 *
 * Gibt den *Körper* zurück, nicht den Rahmen — der Aufrufer hängt seine
 * Karten hinein und kümmert sich nicht um Kopfzeile und Aufklappen.
 */
export function section(
  parent: HTMLElement,
  beschriftung: string,
  count: number,
): HTMLElement {
  const area = parent.createDiv({ cls: "bsc-section" });
  const header = area.createEl("button", { cls: "bsc-section-head" });
  setIcon(header.createSpan({ cls: "bsc-section-chevron" }), "chevron-down");
  header.createSpan({ text: beschriftung });
  header.createSpan({ cls: "bsc-section-count", text: String(count) });

  const body = area.createDiv({ cls: "bsc-section-body" });
  header.onclick = () => area.toggleClass("is-collapsed", !area.hasClass("is-collapsed"));
  return body;
}
