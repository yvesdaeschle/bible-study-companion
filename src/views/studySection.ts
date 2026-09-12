import { setIcon } from "obsidian";

/**
 * Ein aufklappbarer Abschnitt im Studienbereich.
 *
 * Alle vier Abschnitte — Notizen, Studienanmerkungen, Erwähnungen, Medien —
 * sehen gleich aus und verhalten sich gleich. Das ist Absicht: wer beim
 * Studium sucht, soll die Zahl im Kopf ablesen können, ohne erst zu
 * begreifen, welche Art Abschnitt vor ihm steht.
 *
 * Gibt den *Körper* zurück, nicht den Rahmen — der Aufrufer hängt seine
 * Karten hinein und kümmert sich nicht um Kopfzeile und Aufklappen.
 */
export function abschnitt(
  eltern: HTMLElement,
  beschriftung: string,
  anzahl: number,
): HTMLElement {
  const bereich = eltern.createDiv({ cls: "bsc-section" });
  const kopf = bereich.createEl("button", { cls: "bsc-section-head" });
  setIcon(kopf.createSpan({ cls: "bsc-section-chevron" }), "chevron-down");
  kopf.createSpan({ text: beschriftung });
  kopf.createSpan({ cls: "bsc-section-count", text: String(anzahl) });

  const koerper = bereich.createDiv({ cls: "bsc-section-body" });
  kopf.onclick = () => bereich.toggleClass("is-collapsed", !bereich.hasClass("is-collapsed"));
  return koerper;
}
