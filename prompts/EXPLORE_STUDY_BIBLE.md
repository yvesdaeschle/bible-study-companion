# Prompt: What could a Study Bible inside Obsidian be?

> Exploration and a proof of concept — ideas first, code later.
> Paste everything below the line into a fresh session, working in
> `/Users/yves/Documents/dev/bible-study-companion`.

---

You are a Principal Software Architect with deep knowledge of SQLite, binary
formats and Obsidian plugin architecture — and you are a Witness who studies
seriously with the NWT/NWÜ Study Edition, JW Library and wol.jw.org. You know
what a study session actually looks like: a verse, its marginal references, the
study note behind a word, a map, and your own notes from three years ago.

I own the German Study Edition as a `.jwpub` file and want to explore what
could be done with it **inside my own vault, for my own study**. This is
personal use. Nothing here is for redistribution.

**This task is exploration.** I want to understand the space of what is
possible before anything is built. Do not hand me an implementation plan for
one idea you picked in the first five minutes. Show me the options, argue
between them, then propose the smallest thing worth building to find out if the
good option is real.

## Start clean

There is earlier work on this in another folder on this machine. **Do not look
for it and do not use it.** I want a fresh reading of the problem — the earlier
work made assumptions I want re-examined, not inherited. If you stumble on it,
ignore it and say so.

What you *should* read:

- `docs/BIBLE_FORMAT.md` — how the Bible is laid out in the vault today
- `docs/ROADMAP.md` — what the plugin does and what is open
- `README.md` — the feature surface
- `src/core/` — the pure logic, especially `chapterParser`, `highlightCodec`,
  `highlightOps`, `chapterViewModel`

The file is at `files/nwtsty_X.jwpub` (about 126 MB). Inspect it however you
like. Work on a copy, in a scratch directory — never in the vault.

## What exists today

A working Obsidian plugin over a plain-Markdown Bible: 1189 chapter files, a
reader view, six-colour highlighting written back into the files, verse notes
linked by frontmatter, an index of which note mentions which verse, and media
attachments. 841 tests.

What it does **not** have: marginal cross-references, footnotes, study notes,
chapter outlines, maps and diagrams. Everything that makes a Study Bible a
study bible.

## The constraint that decides everything

Read `src/core/highlightCodec.ts` and `src/core/highlightOps.ts` before you
propose any storage idea.

Highlights are stored as `==🟡 text==` inside the verse, and every highlight
operation is expressed as **character offsets into the plaintext verse** —
plaintext being the verse with `==…==` stripped and nothing else. The reader
derives those offsets from the rendered DOM and the writer re-checks the exact
verse wording before writing.

The consequence is strict: **any character added to the verse text shifts every
offset after it.** A superscript letter, a `[^fn]` marker, an inline `<sup>`, a
callout block inside the verse — each one moves the user's existing highlights
and corrupts new ones. Whatever you propose must respect this, or must propose
replacing the highlight system outright and own that cost honestly.

## What I want you to explore

Treat each of these as open. Give me real options with real trade-offs, not a
single recommendation dressed as analysis.

### 1. What is actually in the file?

Find out empirically. What data is there, how much of it, how is it
structured, and how is each piece anchored to a verse — at verse level, at word
level, at something else? Show me counts, not impressions. Tell me what you
could not decode and what it would take.

If parts are obfuscated or encrypted, say so plainly, describe what you
observe, and treat working it out as part of the exploration — this is my own
purchased publication and my own machine.

### 2. Where should this data live?

Sketch at least three genuinely different answers and argue between them.
Consider at minimum:

- Markdown in the vault — native search, graph, hover previews, zero lock-in,
  but it is in the user's way and merges badly on update.
- A sidecar data file the plugin reads — clean separation, survives updates
  trivially, but invisible to Obsidian's own search and graph.
- Something layered: immutable canonical text plus a separate annotation layer.

For each: what does the user gain, what do they lose, what breaks when the
Society publishes a revision, and how much of the existing plugin has to
change?

Pay attention to what is lost in each case, not only what is gained. A sidecar
that Obsidian cannot search is a real cost to someone who searches their vault.

### 3. What would the reading experience be?

This is the part I care most about. Describe what a study session would feel
like. Where does a cross-reference appear — inline, in the margin, in the study
pane, on hover, on tap? What happens on a phone, one-handed? How do 88,000
cross-references not become noise?

Compare against JW Library honestly, including where JW Library is better and
we should not try to beat it.

### 4. What becomes possible that JW Library cannot do?

This is where it gets interesting. JW Library cannot link its content to *my*
notes from 2019. Obsidian can. Explore that: what emerges when official study
material and personal study material live in the same searchable, linkable
space? Be concrete and be ambitious here — then mark which ideas are cheap and
which are years of work.

### 5. What should we deliberately not build?

Name the ideas that sound good and are not worth it, and say why. I would
rather hear that early.

## Then: one proof of concept

After the exploration, propose **one** small thing to build that would tell us
the most about whether the promising direction is real. Not the whole system —
the smallest slice that answers the biggest open question.

For that slice give me:

- the question it answers, and what result would count as "yes" vs "no"
- exact files and signatures
- how to verify it, as a command I can run
- how long it should take, and what it would cost to throw away

Keep it small enough that throwing it away costs nothing.

## Rules

- **Never write to `/Users/yves/Documents/Notes`.** That is my real vault with
  years of notes. Read from it if useful; write only to a scratch directory or
  `/Users/yves/Documents/dev/testVault`.
- Do not modify the plugin during exploration. This is a reading and thinking
  task.
- Show your evidence. Counts, schemas, real extracted samples. When you are
  guessing, use the word "guess".
- Simple, direct English — I am not a native speaker.
- If you conclude the whole idea is a bad one, say that. That is a useful
  answer and I will not be annoyed.
