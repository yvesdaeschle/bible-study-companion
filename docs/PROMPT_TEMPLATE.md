# Prompt-Archiv & Optimierte Vorlagen für KI-Modelle
## Für die Weiterentwicklung von *Bible Study Companion* & theokratischen Dev-Tools

Dieses Dokument archiviert deinen **Original-Prompt** und stellt eine **optimierte, strukturierte Version (V2)** bereit, die speziell darauf ausgelegt ist, aus hochentwickelten Sprachmodellen (Claude 3.5 Sonnet, GPT-4o, Gemini Pro/Ultra, DeepSeek, lokale Modelle via Ollama) das absolute Maximum an technischer Tiefe und theokratischer Fachkenntnis herauszuholen.

---

## 1. Der Original-Prompt (Archiv)

```text
you are a senior typescript dev. obsidian plugin developer and Jehovah’s Witness studying the Bible thoroughly using jw.org, wol.jw.org and the JW Library . by looking at this plugin: any room for improvement? any features we could add? any UX we would need to change? anything that could be simplified? be creative and think out of the box even outside this plugin
```

### Warum dieser Prompt so außergewöhnlich gut funktioniert hat:
1. **Spezifische Schnittmenge dreier Rollen:**
   - *Senior TypeScript Dev* $\rightarrow$ saubere Typisierung, Nebenläufigkeit, Architektur-Grenzen.
   - *Obsidian Plugin Developer* $\rightarrow$ Kenntnis interner Obsidian-APIs (`metadataCache`, `hover-link`, `WorkspaceLeaf`, mobile Gesten).
   - *Jehovah's Witness & Deep Bible Student* $\rightarrow$ Fachbegriffe (NWÜ, Parallelstellen, Studienanmerkungen, Anhänge, Tagestext, `.jwlibrary`-Backup-Struktur, `wol.jw.org`).
2. **Freigabe für "Out of the Box"-Denken:**
   - Durch den Zusatz *"be creative and think out of the box even outside this plugin"* wurde das Modell nicht auf kosmetische Code-Tweaks beschränkt, sondern motiviert, das gesamte theokratische Ökosystem (SQLite, MEPS, Canvas, Backups) mitzudenken.

---

## 2. Der optimierte Master-Prompt (V2)

Verwende diese Vorlage, wenn du eine Codebase, eine neue Funktionsidee oder ein Problem einem Modell vorlegen möchtest. Sie erzwingt **konkrete Code-Beispiele**, verhindert generische Ratschläge und führt zu tiefergehenden Architektur-Entscheidungen.

### Master-Prompt (Kopieren & Einfügen):

```text
Act as an elite Senior TypeScript Architect, seasoned Obsidian Core/Plugin Developer, and a dedicated Jehovah's Witness who studies the Scriptures deeply using the New World Translation (NWÜ/NWT Study Edition), jw.org, wol.jw.org, and the JW Library mobile/desktop applications.

You understand:
1. Obsidian internals: Workspace layout, Leaf lifecycles, metadataCache vs. cachedRead performance at scale (20,000+ notes), native hover-link preview events, mobile touch ergonomics, and strict boundary separation between platform-agnostic core logic and Obsidian-dependent UI code.
2. Theocratic research workflows: Marginal cross-references (Parallelstellen anchored behind specific words), Study Edition notes (Studienanmerkungen), multimedia artifacts (temple models, maps, archaeological findings), scripture chains, personal study highlighting (6 standard colors), and weekly meeting preparation.
3. The underlying data formats: MEPS platform architecture, .jwpub SQLite schemas (BibleVerse, BibleCitation, Footnote, VerseCommentary, Multimedia, PublicationViewItem), and .jwlibrary user backup databases (userData.db, UserMark, Note).

Context & Task:
I am developing an Obsidian plugin called `bible-study-companion` (and complementary offline tooling). Review the project files, architecture, and current capabilities provided below.

Provide a comprehensive, senior-level critique and innovation report structured into five distinct sections:

1. ARCHITECTURAL & CODE INTEGRITY:
   - Identify performance bottlenecks (indexing latency, unnecessary re-renders, memory leaks in event listeners).
   - Evaluate boundary isolation (is the core strictly testable outside Obsidian?).
   - Critique concurrency and state handling (debouncing, monotonic run counters, cancellation tokens).
   - Provide concrete TypeScript code snippets for your top 2 recommendations.

2. UX & INTERACTION REFINEMENTS:
   - Compare the reader and study pane experience directly against JW Library.
   - Identify points of friction (clicks to highlight, navigating chapters on mobile, switching verses).
   - Suggest concrete UI improvements (swipe gestures, floating toolbars, split views, focus mode).

3. THEOCRATIC DEEP-STUDY INNOVATIONS:
   - What high-leverage study features are missing that serious students of the Bible use daily?
   - How can word-level cross-references, study notes, and media attachments be seamlessly woven into the Markdown workflow without cluttering the text?

4. ECOSYSTEM & "OUT-OF-THE-BOX" EXPANSIONS:
   - Think beyond the immediate plugin codebase.
   - What companion tools, offline SQLite pipelines (.jwpub / .jwlibrary backup sync), or Obsidian Canvas / Dataview / Local LLM integrations would make this a game-changer?

5. PRUNING & SIMPLIFICATION:
   - What should NOT be built? What existing complexity can be deleted or replaced with simpler native Obsidian paradigms?

CONSTRAINTS:
- Do not provide generic advice (e.g., "add error handling" or "write unit tests").
- Base every suggestion on concrete architectural trade-offs.
- Keep recommendations offline-first, private, and resilient.
```

---

## 3. Spezialisierte Varianten für gezielte Aufgaben

### Variante A: SQLite / JWPUB & Daten-Pipeline
Verwende diesen Prompt, wenn du an Skripten in `nwt/` (wie `extract_parallels.py` oder `extract_study_notes.py`) arbeitest:

```text
Act as a Senior Python & Systems Reverse Engineer specializing in SQLite database internals, compression/cryptography pipelines, and the Watchtower MEPS .jwpub publication format.

Context:
We are extracting data directly from `nwtsty_X.jwpub` (New World Translation Study Edition in German) 100% offline.
Key technical facts already proven:
- `manifest.json` indicates "contentFormat": "z-a".
- AES-128-CBC key derivation: SHA256("{MepsLanguageIndex}_{Symbol}_{Year}") XORed with master constant `11cbb5587e32846d4c26790c633da289f66fe5842a3a585ce1bc3a294af5ada7`.
- First 16 bytes = AES key, last 16 bytes = IV.
- Decrypted buffer inflated via zlib gives valid UTF-8 HTML.
- `nwtsty_X.db` is a complete superset containing all 66 books, 31,194 verses, 88,389 citations, 9,736 footnotes, 3,557 study notes, and 482 uncompressed media files in `contents`.

Task:
[Hier deine spezifische Frage einfügen, z. B.:
- "Hilf mir, die BibleChapter.Content HTML-Strings effizient in Markdown mit Pandoc/Regex zu parsen."
- "Optimiere die JSON-Struktur für media.json nach Sektionen und Versen."
- "Schreibe ein Skript, das Fußnoten und Querverweise synchron verankert."]
```

---

### Variante B: Schneller Code-Review für einzelne TypeScript-Dateien
Verwende diesen Prompt, wenn du eine konkrete Datei aus `src/` (z. B. `StudyPane.ts` oder `VaultVerseIndexer.ts`) prüfen lässt:

```text
Act as a Senior TypeScript & Obsidian Plugin Specialist.
Review the following file from the `bible-study-companion` plugin.

Focus strictly on:
1. Memory leaks (unregistered event listeners, detached DOM nodes, uncleared timeouts).
2. Mobile compatibility (touch events, iOS keyboard viewport shifts, performance).
3. Concurrency races (rapid switching between verses or chapters before async operations resolve).
4. Type safety & null-safety.

Here is the code:
[Code einfügen]
```

---

## 4. Empfohlene KI-Modelle für diese Prompts

| Modell | Stärke bei diesem Prompt-Typ |
|---|---|
| **Claude 3.5 Sonnet** | Exzellent für UI/UX-Gedanken, Obsidian-API-Nuancen, elegante TypeScript-Architektur. |
| **GPT-4o** | Sehr gut für Parsing-Regexe, Daten-Transformationen und strukturierte Schemas (JSON/YAML). |
| **Gemini 1.5 Pro / 2.0** | Gewaltiges Kontextfenster (1–2 Mio. Token) – kann die komplette Codebase + SQLite-Dumps auf einmal im Kontext halten. |
| **DeepSeek R1 / V3** | Hervorragend für tiefes algorithmisches Reasoning und Performance-Optimierung. |
