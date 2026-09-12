# Claude Opus Prompt: Krypto-Verifikation, Format-Audit & Resiliente Bibel-Architektur
## Für ein unabhängiges Peer-Review durch Claude Opus vor dem Bau des Importers

Verwende diesen Prompt, wenn du möchtest, dass **Claude Opus** unsere Entschlüsselung, den mathematischen Schlüssel und die Datenbankstrukturen **völlig unabhängig selbst nachrechnet, auditiert und verifiziert**, bevor es die Update- und Highlight-Architektur entwirft.

---

## Der Copy-Paste Prompt für Claude Opus

```text
You are a Principal Security Researcher, Cryptographic Reverse Engineer, and Senior Systems Architect specializing in SQLite database internals and Obsidian Plugin design.

I want you to independently AUDIT and VERIFY our reverse-engineering of the Watchtower MEPS (JW Library) .jwpub publication format, test the key derivation formula against raw ciphertext, and then formulate a complete, update-resilient Bible architecture for an Obsidian plugin.

Do not blindly accept our conclusions. Verify the math, examine potential edge cases, and challenge the design trade-offs.

---

### PART 1: INDEPENDENT CRYPTOGRAPHIC & FORMAT VERIFICATION

Here is the raw data extracted from `nwtsty_X.jwpub` (German New World Translation Study Edition):

1. `manifest.json` excerpt:
```json
{
  "name": "nwtsty_X.jwpub",
  "version": 1,
  "contentFormat": "z-a",
  "mepsPlatformVersion": 2.100000,
  "mepsBuildNumber": 13760,
  "publication": {
    "symbol": "nwtsty",
    "language": 2
  }
}
```

2. Inside `nwtsty_X.jwpub` is an uncompressed ZIP container named `contents`, which holds `nwtsty_X.db` (SQLite) and 482 unencrypted JPEGs/SVGs.

3. In `nwtsty_X.db`, the table `Publication` contains:
   - `MepsLanguageIndex`: 2 (German)
   - `Symbol`: "nwtsty"
   - `Year`: 2025
   - `IssueTagNumber`: 0

4. In table `BibleVerse`, the `Content` column of row 0 (Genesis 1:1) is an 80-byte encrypted BLOB with this exact hex:
`a35b12e68e6ec2a23e601f3959acb5886a0122a4eb9c2d0742ae5f5bae7b3ed6ab9ebfea552af61412073df5a8125a86fd2e04f002a09763524283430596a9397bcb89d04f36bbc1d7cc3db243c6d16d`

5. Our proposed key derivation hypothesis:
   - Format string: `"{MepsLanguageIndex}_{Symbol}_{Year}"` -> `"2_nwtsty_2025"`
   - Master XOR constant: `11cbb5587e32846d4c26790c633da289f66fe5842a3a585ce1bc3a294af5ada7`
   - Transform: `SHA256("2_nwtsty_2025") ^ XOR_KEY`
   - First 16 bytes = AES-128 key, Last 16 bytes = IV
   - Decryption: AES-128-CBC -> zlib inflate -> UTF-8 HTML string.

YOUR TASK FOR PART 1:
1. Verify this cryptographic procedure. Provide standalone Python / TypeScript verification code that decrypts the exact hex string above.
2. Confirm whether the resulting plaintext is valid UTF-8 and represents the German Genesis 1:1 (`<span id="v1-1-1" class="v">Am Anfang erschuf Gott Himmel und Erde.</span>`).
3. Audit potential edge cases:
   - What happens when `IssueTagNumber` is non-zero (e.g. for Watchtower / Workbook study issues)?
   - How does MEPS handle AES block padding (is it standard PKCS#7, or raw CBC with exact lengths stored in `ContentLength`)?
   - Are there platform differences (Android vs iOS vs Windows MEPS databases)?

---

### PART 2: THE "SUPERSET" DATABASE AUDIT

We found that `nwtsty_X.db` is not just an add-on for the Gospels, but contains:
- Complete Bible text: All 66 books, 1,189 chapters, 31,194 verses (OT text is verbatim identical to standard NWT).
- 88,389 marginal cross-references mapped to word boundaries (`data-mid`).
- 9,736 footnotes mapped to word boundaries (`data-fnid`).
- 3,557 Study Notes (`VerseCommentary`).
- 482 media files in `contents` with 1,090 verse links (`VerseMultimediaMap`) and a 19-book hierarchy (`PublicationViewItem`).

YOUR TASK FOR PART 2:
- Assess whether relying SOLELY on `nwtsty_X.jwpub` (dropping `nwt_X.epub` and `nwt_X.jwpub` entirely) is architecturally sound.
- Are there any blind spots or missing Old Testament assets when using the Study Edition as the sole single source of truth?

---

### PART 3: THE UPDATE & HIGHLIGHT RECONCILIATION PROBLEM

Currently, our Obsidian plugin (`bible-study-companion`) stores the Bible as Markdown files (e.g. `Bibel/01 1. Mose/1Mo 1.md`), where users:
- Highlight verse portions in 6 colors using Obsidian syntax: `==#e5a00d Markierter Text==`.
- Create personal study notes in `Notes/Bibelstudium/` with `verse: "[[Matthäus 24#14|Mt 24:14]]"`.
- Store media links in `Resources/Bibel/Medien/medien-index.md`.

**The Critical Challenge:**
When a new version of `nwtsty_X.jwpub` is released (e.g. new Study Edition books, revised footnote text, updated rendering) and we re-import the Bible:
- How do we update the underlying Bible text, cross-references, and footnotes WITHOUT destroying or shifting the user's existing highlights (`==color text==`), comments, or note associations?
- If naive file overwriting is used, years of user highlights are erased.

YOUR TASK FOR PART 3:
Propose the optimal architectural format and merge strategy:
1. **Format Evaluation**:
   - Option A: 1,189 Markdown files with an AST 3-way reconciliation engine.
   - Option B: SQLite / JSON as a read-only base layer + Virtual Markdown / dynamic DOM rendering.
   - Option C: Decoupled Layered Architecture (Immutable Scripture Layer + Mutable Annotation/Highlight Layer storing `{ verseId, charOffset, length, color, textSnapshot, created }`).
   - Which option provides the best balance between native Obsidian feel (instant search, Graph view, zero lock-in) and total update safety?
2. **Reconciliation Algorithm**:
   - Design the exact algorithm (with code/pseudocode) that migrates existing user highlights onto the newly imported text, using fuzzy Levenshtein / token alignment when minor punctuation or wording changes occur.
   - Explain how conflict resolution should be handled when a verse is drastically rewritten.
3. **Media & Study Notes Architecture**:
   - Propose the exact JSON schema for `media.json` (static metadata structured by both `by_verse` and `by_section` for maps, reconstructions, etc.).
   - Structure for Study Notes (`Notes/Bibelstudium/Studienbibel/` in Markdown) so that upstream note revisions can be updated without overwriting personal notes added to the same file.

Deliver an exhaustive, rigorous engineering plan.
```

---

## Was diese Version besonders macht:

1. **Echter Kryptografie-Test:** Enthält den **exakten 80-Byte-Hexdump** von 1. Mose 1:1. Opus kann nicht halluzinieren – es muss den Python-Code ausführen oder die Math-Schritte durchrechnen, um `<span id="v1-1-1" class="v">Am Anfang erschuf Gott Himmel und Erde.</span>` herauszubekommen.
2. **Kritische Überprüfung der Superset-These:** Opus prüft unabhängig, ob der Wegfall von EPUB und Standard-JWPub irgendwelche Nachteile oder blinde Flecken hat.
3. **Fokus auf die AST-Reconciliation:** Opus liefert dir eine mathematisch und algorithmisch durchdachte Lösung für das Highlight-Update-Problem.
