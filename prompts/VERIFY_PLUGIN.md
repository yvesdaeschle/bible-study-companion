# Prompt: Verify the whole plugin — Architecture, Functionality, UX

> Paste everything below the line into a fresh session, working in
> `/Users/yves/Documents/dev/bible-study-companion`.

---

You are a Senior TypeScript Architect and Obsidian plugin engineer, and you
study the Bible with the NWT/NWÜ, JW Library and wol.jw.org. Your job today is
**verification, not feature work**: establish whether `bible-study-companion`
actually works, end to end, and report exactly what you found.

## Ground truth — do not re-derive this

| Thing | Value |
|---|---|
| Repo | `/Users/yves/Documents/dev/bible-study-companion` |
| Real vault — **READ ONLY** | `/Users/yves/Documents/Notes` |
| Test vault — safe to write | `/Users/yves/Documents/dev/testVault` |
| Bible location in a vault | `Resources/Bibel/<NN Buch>/<Buch> <Kapitel>.md` |
| Verse format | `###### <n>` on its own line, verse text below |
| Highlight format | `==🟡 text==` — six colours, emoji + space + text |
| Study notes | `Notes/Bibelstudium/`, linked by frontmatter `verse:` |

Commands:

```bash
npm run build          # tsc --noEmit + esbuild → dist/
npm test               # build, then the full suite
npm run test:vault     # the three vault tests against testVault
npm run setup:testvault  # (re)provision testVault from the real vault
npm run dev            # esbuild watch → dist/ (testVault symlinks to it)
```

Read `docs/ROADMAP.md` first — it lists what is already done and what is
knowingly open. Do not re-report known-open items as new findings.

Code comments are in German and explain *why*, often citing the bug that
motivated the code. Read them; they are the most reliable documentation in the
repo. Match that style in anything you write.

## Hard rules

1. **Never write to `/Users/yves/Documents/Notes`.** Not a file, not a
   highlight, not a note. Read from it only. Every write goes to the test
   vault. If you need a fixture, copy it.
2. **Do not touch `/Users/yves/Documents/dev/nwt` or `files/*.jwpub`.** Out of
   scope for this task.
3. **Report before you fix.** For anything you find, first state the finding
   with its evidence. Only fix after that, and say which findings you fixed.
4. **Do not weaken a test to make it pass.** If a test fails, decide whether
   the test or the code is wrong, and argue it. Say which.
5. If you cannot verify something, say so plainly. "Not verified" is a valid
   and useful result. Never present reasoning as if it were observation.

## Track 1 — Architecture

The load-bearing invariant: **`src/core/` and `src/data/` contain pure logic
and never import `obsidian` at runtime.** That is what makes the business logic
testable in plain Node without mocks. `tests/__tests__/architecture.test.ts`
enforces it.

Check:

- [ ] The guard still passes, and still catches what it claims to
      (value import, `require`, dynamic `import`, bare import; allows
      `import type`).
- [ ] No file in `src/views/` or `src/indexers/` imports `node:fs` / `node:path`
      — those are Obsidian-side and must work on mobile.
- [ ] Nothing in `src/core/` imports from `src/views/`, `src/obsidian/` or
      `src/indexers/`. Dependencies point inward only.
- [ ] Every adapter that owns a resource releases it: event listeners,
      `Scope`s pushed onto `app.keymap`, timers, index subscriptions. Trace
      each `addEventListener` / `pushScope` / `setTimeout` to its removal.
- [ ] `onunload` and `onClose` leave nothing behind — including the popover,
      which lives on `document.body` and not in the view.

Report the dependency direction as a short list, not a diagram.

## Track 2 — Functionality

### 2a. The write path — the highest-stakes code in the plugin

Everything else is recoverable. This writes into Bible files.

The design: highlight positions are **character offsets into the plaintext
verse** (`highlightCodec.plain()` strips `==…==` and nothing else). The reader
computes them from the rendered DOM; the writer re-reads the file inside
`vault.process` and refuses to write if the verse text changed since it was
drawn (`highlightOps.applyToVerse`).

Verify by reasoning *and* by running:

- [ ] `npm run test:vault` passes. Record the numbers it prints (verses,
      highlight operations, errors).
- [ ] Apply-then-remove restores the verse byte for byte — including on verses
      that **already carry a highlight**. (This was broken in the tests once:
      they hardcoded highlight index 0.)
- [ ] A selection spanning an existing highlight is refused, not guessed.
- [ ] Emoji survive the disk roundtrip as single characters; `Ịssachar` and
      `Sẹbulon` survive intact.
- [ ] Two rapid highlight clicks cannot lose one another.
- [ ] A file changed by sync mid-operation is never silently overwritten.

### 2b. Reading and navigation

- [ ] All 1189 chapters resolve to a real file — including the five
      single-chapter books (Obadja, Philemon, 2./3. Johannes, Judas), which are
      `<Buch>.md` and **not** `<Buch> 1.md`.
- [ ] Books with umlauts resolve. macOS stores filenames decomposed (NFD);
      paths built in NFC will not match on a string compare.
- [ ] Chapter navigation crosses book boundaries and stops at both ends of the
      Bible.
- [ ] Every reference format the omnibox claims to accept actually parses.

### 2c. Index and study pane

- [ ] Renaming, deleting and moving a note updates the index — the badge count
      must not drift. (Entries are keyed by the path they came in under, not
      by the live `file.path`.)
- [ ] Overlapping index passes cannot double-count.
- [ ] An open draft is never silently discarded: not on verse change, not on
      clicking another card's pencil, not on closing the view.

### 2d. Concurrency

Look for: stale async results overwriting newer ones, un-cancelled work after
dispose, debounced paths that can starve under a sync storm, and state that is
read before an `await` and written after it.

## Track 3 — UX

This is where tests cannot reach. Provision the test vault and look with your
own eyes.

```bash
npm run setup:testvault && npm run build
open "obsidian://open?path=%2FUsers%2Fyves%2FDocuments%2Fdev%2FtestVault"
```

If screen capture fails with an audio/video stream error, that is the macOS
**Screen Recording** permission for the Claude app. You cannot fix it — tell
the user the exact path (System Settings → Privacy & Security → Screen
Recording), and continue with what you *can* verify. Do not loop on it.

Judge against JW Library, which is the reference the user actually uses:

- [ ] **Reading.** Is the verse column stable — does the left text edge stay
      put from verse to verse? Is the active verse obvious without being loud?
- [ ] **Highlighting.** Select text → how many actions until the colour is
      applied? Count them. Compare to JW Library.
- [ ] **Touch targets.** Measure them. Apple asks for 44pt, Material for 48dp.
      The verse number and the six colour dots are the highest-frequency
      targets in the whole plugin — check those first, at 375 px width.
- [ ] **The popover at the edges.** Open the verse menu on the first and last
      verse of a chapter, and near the right edge. It must flip or slide, never
      clip.
- [ ] **Swipe.** Left = forward, right = back. It must *not* fire while text is
      selected, while a menu is open, on a two-finger gesture, or when the
      gesture starts in the screen-edge zone where Obsidian opens its sidebars.
- [ ] **Narrow layout.** Below 650 px the split becomes a tab pair. Does the
      second tab say which verse is selected?
- [ ] **Hover previews.** Hovering a card title or a wiki-link in a study card
      should show Obsidian's own page preview.
- [ ] **Keyboard.** With the note editor open, `⌘↵`, `Esc`, `⌘B/I/K` and `Tab`
      must reach the editor. With it closed, they must reach Obsidian.

Also ask the questions tests never ask: what takes more clicks than it should?
What is on screen that does not earn its place? What does a reader need that
is not there?

## How to report

Findings first, ranked by severity, each with:

- **What** — one sentence.
- **Where** — `file.ts:line`.
- **Evidence** — the command you ran and its output, or what you saw. Not "this
  could happen": show that it does, or label it explicitly as unverified.
- **Why it matters** — what the user loses.

Then a table:

| Priority | Area | Finding | Verified how | Proposed fix |

End with: what you verified, what you could not verify and why, and the single
change you would make first.
