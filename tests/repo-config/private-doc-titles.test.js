// Repo-meta test: no pointers to documents that are not in this repository.
//
// Why this test matters: comments, sidecars and docs named planning documents
// kept elsewhere by a title built from their file name ("see the lamp warm up
// timeout plan") or by a section label ("plan §4.1"). A reader of this
// repository can follow none of them, and the habit spreads because every new
// comment copies its neighbour (`AGENTS.md`, "Writing"). A sentence states the
// reason itself instead, and links a doc only when that doc is in this tree.
//
// The backlog is cleared path by path, so the guard holds only the CLEANED
// paths at zero: each cleaned batch adds its paths below, and a path stays
// listed for good. Folders a batch has not reached yet are named in its
// entry's `pending` list and leave that list once they are clean.
//
// What counts as a pointer (the shapes the backlog used):
//
//  - "the <two or more lower-case words> <type>", where <type> is a document
//    kind such as plan, followup, findings, review or doc, and no word of the
//    run is an article ("the writer accepts the document" is prose); or one
//    hyphenated word before a kind that nearly always names a document ("the
//    lamp-rig plan", "the lamp-rig doc");
//  - "plan §<n>", in any case, and a bare section number ("(§4.7)");
//  - "plan <date>" ("plan 2026-03-02", "plan 2026-03-11-0830"), a dated
//    name "<yyyy-mm-dd-hhmm>" standing alone, and the date before the title
//    ("2026-03-30 rollout plan").
//
// Comments and prose are wrapped at a fixed width, so each line is also read
// together with the next line of the same paragraph: a pointer that spans the
// break counts at the line it starts on. The words around a break are more
// often ordinary prose ("the engine paces / notes"), so across one a title
// must end in a kind that nearly always names a document, or in "review" or
// "feedback", and hold no function word ("this", "with", "about"). Hits in
// the packages whose comments are not reworded yet (`WRAPPED_PENDING`) are
// counted, and the count may not exceed WRAPPED_BACKLOG; elsewhere it is zero.
//
// Shapes that are not pointers and are left alone: a doc's own heading,
// whose title ends "- followup" by the docs naming convention; a type word
// that describes the noun after it ("the summary map", "the plan
// percentiles", "the doc comment", from the DESCRIBED list); a section of a
// standard, of the licence or of a file in the tree ("RFC 4648 §10"); and
// the file name of a doc in the tree, where the dated name goes on with
// "-<title>.md". Such a file name counts when no tracked file carries it: a
// link to a doc that is not here is the same dead end as its title.
//
// Limits: only tracked files are read (a new file is seen once staged, as by
// the sibling guards that list through `tracked-tree.js`); only text files of
// the extensions below; a title with an upper-case word ("the LED near-white
// tint plan") is missed unless it also carries a section label or a date; so is
// a title without "the" before it ("(lamp-setup plan M1)"), which a later
// batch clears by hand. Also missed: a possessive before the section sign
// ("the plan's §Iteration 3"), a section named rather than numbered, the
// plural "docs", an article inside the title ("the symbol gallery a notes")
// and files with no listed extension (dotfiles such as `.prettierignore`).
// Also out of reach by construction: an untitled pointer ("the plan", "the
// plan's deviation log") carries no title to match, so a folder listed below
// can still hold those. Review and finding labels ("E-1", "G-8") are not
// doc pointers and are out of scope here. Ordinary prose that matches ("each
// time the summary is built") is reworded, so the zero stays exact. The guard
// is a floor: the rule in `AGENTS.md` binds every line.

import { describe, expect, it } from "vitest";

import { readTracked, trackedFiles } from "./tracked-tree.js";

/**
 * The cleaned paths. `path` is a folder (ending in `/`) or a file, repo-
 * relative; `pending` lists folders (or files) under it, relative to
 * `path`, that a later batch still has to clean. An empty `pending` means
 * zero hits for the shapes this guard matches, not that no pointer
 * survives: a pointer with one word before its type, a title wrapped over
 * three lines, or a kind before a date ("follow-up 2026-09-30") passes it,
 * and is cleared by hand.
 *
 * @type {readonly { path: string, pending: readonly string[] }[]}
 */
export const CLEANED = [
  { path: "GpsPlusSlamJs_AppFramework/", pending: [] },
  { path: "GpsPlusSlamJs_AnchorStarter/", pending: [] },
  { path: "GpsPlusSlamJs_DesignSystem/", pending: [] },
  { path: "GpsPlusSlamJs_EditorKit/", pending: [] },
  { path: "GpsPlusSlamJs_Globe/", pending: [] },
  { path: "GpsPlusSlamJs_Landing/", pending: [] },
  { path: "GpsPlusSlamJs_MinimalExample/", pending: [] },
  { path: "GpsPlusSlamJs_Osm/", pending: [] },
  { path: "GpsPlusSlamJs_OsmDemo/", pending: [] },
  { path: "GpsPlusSlamJs_PhysicsDemo/", pending: [] },
  { path: "GpsPlusSlamJs_QrTrackingDemo/", pending: [] },
  { path: "GpsPlusSlamJs_RecorderApp/", pending: [] },
  { path: "GpsPlusSlamJs_SiteWorker/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/", pending: ["src/"] },
  { path: "GpsPlusSlamJs_TourViewer/src/__golden__/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/characters/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/checks/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/dev-server/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/editor/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/editor3d/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/kinds/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/landing/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/placement/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/splat-trainer/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/test-support/", pending: [] },
  { path: "GpsPlusSlamJs_TourViewer/src/workers/", pending: [] },
  { path: "GpsPlusSlamJs_WayfindingHudDemo/", pending: [] },
  { path: ".github/", pending: [] },
  { path: "docs/", pending: [] },
  { path: "scripts/", pending: [] },
  { path: "tests/", pending: [] },
  { path: "AGENTS.md", pending: [] },
  { path: "CLAUDE.md", pending: [] },
  { path: "CONTRIBUTING.md", pending: [] },
  { path: "README.md", pending: [] },
  { path: "knip.json.md", pending: [] },
  { path: "tsconfig.demo-base.json.md", pending: [] },
  { path: "vitest.config.js", pending: [] },
  { path: "vitest.config.js.md", pending: [] },
  { path: "wrangler.toml.md", pending: [] },
];

/**
 * Files excluded from scanning, each with its reason. Kept to this guard
 * file alone, whose header comments and unit tests intentionally carry
 * literal examples of every pointer shape.
 *
 * @type {readonly { path: string, why: string }[]}
 */
export const EXEMPT = Object.freeze([
  {
    path: "tests/repo-config/private-doc-titles.test.js",
    why: "header comments and unit tests carry literal examples of every pointer shape",
  },
]);

/**
 * Packages that still hold pointers wrapped over a line break. A package
 * leaves the list, and `WRAPPED_BACKLOG` falls, when its hits are reworded.
 */
const WRAPPED_PENDING = ["GpsPlusSlamJs_OsmDemo/", "GpsPlusSlamJs_TourViewer/"];

/** The most wrapped pointers those packages may hold: lower it, never raise it. */
const WRAPPED_BACKLOG = 8;

const TYPES =
  "plan|followup|follow-up|findings|review|notes|feedback|results|audit|summary|survey|investigation|guide|doc|document";
// The kinds that nearly always name a document, for a title of one
// hyphenated word: "the on-screen summary" is prose, "the bench-infra plan"
// is not.
const DOC_TYPES =
  "plan|followup|follow-up|findings|audit|investigation|doc|document";
// Nouns a type word can describe ("the summary map"): after one of them the
// type word is an adjective, not the end of a document title.
const DESCRIBED =
  "maps?|percentiles|screens?|panels?|cards?|rows?|tables?|views?|boxe?s?|channels?|text|entry|options?|comments?";
// An article ends the word run: "the writer accepts the document" is prose.
const TITLE = new RegExp(
  `\\bthe (?:((?:(?!(?:the|a|an) )[a-z0-9-]+ ){2,})(?:${TYPES})|([a-z0-9]+-[a-z0-9-]+ )(?:${DOC_TYPES}))\\b(?![ \\t]+(?:${DESCRIBED})\\b)`,
  "g",
);
// "plan §4.1", or a bare section number ("(§4.7)") with no title beside it.
// A section of a standard ("RFC 4648 §10", "the W3C ... spec §3.1"), of the
// licence or of a file in the tree ("`gps-event-markers.ts` §3") is a real
// reference and stays.
const SECTION =
  /\bplan §|(?<!(?:\b(?:RFC \d+|spec|(?:EULA|CLA)(?:\.md)?)|\.(?:ts|md|js|mjs)`?) )§\s?\d+(?:\.\d+)*[a-z]?/gi;
// "plan 2026-03-02" or "plan 2026-03-11-0830"; a dated name standing alone
// ("2026-03-09-1415 M2b", the title on the line before); or the date before
// the title ("2026-03-30 rollout plan"), unless "the" leads it and the
// title pattern has it. A doc file name in the tree goes on with
// "-<title>.md" and is not matched.
const DATED = new RegExp(
  [
    String.raw`\bplan \d{4}-\d{2}-\d{2}(?:-\d{4})?(?![\w-])`,
    String.raw`(?<![\w-])\d{4}-\d{2}-\d{2}-\d{4}(?![\w-])`,
    String.raw`(?<![\w-]|\bthe )\d{4}-\d{2}-\d{2} (?:[a-z][\w-]* ){0,4}(?:${DOC_TYPES}|review|feedback)\b`,
  ].join("|"),
  "gi",
);

// A doc's file name, with or without its folder: "docs/<yyyy-mm-dd>-<title>-plan.md".
const DOC_NAME =
  /(?<![\w-])(?:[\w.-]+\/)*\d{4}-\d{2}-\d{2}(?:-\d{4})?-[\w.-]+\.md\b/g;

const TEXT = /\.(ts|js|mjs|cjs|md|html|css|json|ya?ml|txt)$/i;

/**
 * The pointers of `findDocPointers` as regular-expression matches.
 *
 * @param {string} line
 * @returns {RegExpExecArray[]}
 */
function matchDocPointers(line) {
  const found = [];
  for (const match of line.matchAll(TITLE)) {
    // A doc's own title: "<title> - followup".
    if (match[1]?.endsWith(" - ")) continue;
    found.push(match);
  }
  for (const match of line.matchAll(SECTION)) found.push(match);
  for (const match of line.matchAll(DATED)) found.push(match);
  return found.sort((a, b) => a.index - b.index);
}

/**
 * Every pointer to a document outside the tree in one line of text, as the
 * matched phrases, in order.
 *
 * @param {string} line
 * @returns {string[]}
 */
export function findDocPointers(line) {
  return matchDocPointers(line).map((match) => match[0]);
}

// A title across a line break: its last word, and the words it cannot hold.
const WRAPPED_KIND = new RegExp(`\\b(?:${DOC_TYPES}|review|feedback)$`, "i");
// What every pointer ends in; a cheap test that skips most lines.
const WRAPPED_END = new RegExp(`${TYPES}|§|\\d{4}-\\d{2}`, "i");
const FUNCTION_WORD =
  /\b(?:this|that|these|those|which|its|your|so|to|in|on|at|or|and|as|by|of|for|from|with|no|not|about|under|every|is|are|can|would|took)\b/i;

/** What stands before the words of a comment, quote or prose line. */
const MARKER = /^\s*(\/\/+|\*(?![/*])|#+|>)?\s*/;
/** A line that starts a paragraph of its own: list item, heading, table row. */
const NEW_PARAGRAPH = /^(?:[-*+] |\d+[.)] |#|\||```|\/\*|<!--|$)/;

/**
 * The words of `next` when it carries on the paragraph of `line`, else null:
 * both lines are comment lines of one kind, or both are plain text.
 *
 * @param {string} line
 * @param {string} next
 * @param {boolean} markdown whether "#" opens a heading, not a comment
 * @returns {string | null}
 */
function continuation(line, next, markdown) {
  const [lead, marker = ""] = MARKER.exec(next);
  const words = next.slice(lead.length);
  if (NEW_PARAGRAPH.test(words)) return null;
  const own = MARKER.exec(line)[1] ?? "";
  if (markdown && (marker.startsWith("#") || own.startsWith("#"))) return null;
  if (markdown && line.trimStart().startsWith("|")) return null;
  if (marker === "*") {
    // In Markdown a leading star is a list item, elsewhere a block comment.
    if (markdown || !(own === "*" || line.includes("/*"))) return null;
  } else if (marker.startsWith("//")) {
    // The first line of a comment may stand after code.
    if (!line.includes("//")) return null;
  } else if (marker !== own) {
    return null;
  }
  return words;
}

/**
 * The pointers that start on `line` and end on `next`. One that stands whole
 * on either line is that line's own and is left out.
 *
 * @param {string} line
 * @param {string} next
 * @param {boolean} markdown
 * @returns {string[]}
 */
function findWrappedPointers(line, next, markdown) {
  const words = continuation(line, next, markdown);
  if (words === null || !WRAPPED_END.test(words)) return [];
  const head = line.trimEnd();
  const own = new Set(matchDocPointers(line).map((match) => match.index));
  return matchDocPointers(`${head} ${words}`)
    .filter(
      (match) =>
        match.index < head.length &&
        match.index + match[0].length > head.length + 1 &&
        !own.has(match.index),
    )
    .map((match) => match[0])
    .filter((phrase) =>
      WRAPPED_KIND.test(phrase)
        ? !FUNCTION_WORD.test(phrase)
        : !phrase.startsWith("the "),
    );
}

/**
 * Whether `file` (repo-relative) lies in a cleaned path and in none of its
 * pending folders or files.
 *
 * @param {string} file
 * @param {readonly { path: string, pending: readonly string[] }[]} cleaned
 */
export function isCleaned(file, cleaned) {
  return cleaned.some(
    ({ path, pending }) =>
      (path.endsWith("/") ? file.startsWith(path) : file === path) &&
      !pending.some((entry) =>
        entry.endsWith("/")
          ? file.startsWith(path + entry)
          : file === path + entry,
      ),
  );
}

/**
 * The lines of every readable text file of `files` that is cleaned and not
 * exempt.
 *
 * @param {readonly string[]} files
 * @param {readonly { path: string, pending: readonly string[] }[]} cleaned
 * @param {(path: string) => string} read
 * @param {readonly { path: string, why: string }[]} exempt
 * @returns {{ file: string, lines: string[] }[]}
 */
function readCleaned(files, cleaned, read, exempt) {
  const exemptPaths = new Set(exempt.map((entry) => entry.path));
  const texts = [];
  for (const file of files) {
    if (!TEXT.test(file) || !isCleaned(file, cleaned) || exemptPaths.has(file))
      continue;
    try {
      texts.push({ file, lines: read(file).split("\n") });
    } catch {
      // Tracked but deleted in the working tree: nothing to read.
    }
  }
  return texts;
}

/**
 * `"<file>:<line>: <phrase>"` for every pointer in the cleaned text files
 * that spans a line break, at the line it starts on.
 *
 * @param {readonly string[]} files repo-relative paths
 * @param {readonly { path: string, pending: readonly string[] }[]} cleaned
 * @param {(path: string) => string} read
 * @param {readonly { path: string, why: string }[]} [exempt]
 * @returns {string[]}
 */
export function scanWrapped(files, cleaned, read, exempt = EXEMPT) {
  return readCleaned(files, cleaned, read, exempt).flatMap(({ file, lines }) =>
    lines.flatMap((line, index) =>
      findWrappedPointers(
        line,
        lines[index + 1] ?? "",
        /\.md$/i.test(file),
      ).map((phrase) => `${file}:${index + 1}: ${phrase}`),
    ),
  );
}

/**
 * `"<file>:<line>: <phrase>"` for every pointer on one line of the cleaned text files,
 * and for every dated doc file name that no tracked file carries.
 *
 * @param {readonly string[]} files repo-relative paths
 * @param {readonly { path: string, pending: readonly string[] }[]} cleaned
 * @param {(path: string) => string} read
 * @param {readonly string[]} [tracked] every tracked path, to resolve doc
 *   names against; `files` when left out
 * @param {readonly { path: string, why: string }[]} [exempt] files skipped by
 *   exact repo-relative path; `EXEMPT` when left out
 * @returns {string[]}
 */
export function scanCleaned(
  files,
  cleaned,
  read,
  tracked = files,
  exempt = EXEMPT,
) {
  const known = new Set(
    tracked.map((path) => path.slice(path.lastIndexOf("/") + 1)),
  );
  const hits = [];
  for (const { file, lines } of readCleaned(files, cleaned, read, exempt)) {
    lines.forEach((line, index) => {
      for (const phrase of findDocPointers(line))
        hits.push(`${file}:${index + 1}: ${phrase}`);
      for (const [name] of line.matchAll(DOC_NAME)) {
        if (known.has(name.slice(name.lastIndexOf("/") + 1))) continue;
        hits.push(`${file}:${index + 1}: ${name} (not in the tree)`);
      }
    });
  }
  return hits;
}

describe("private document pointers", () => {
  describe("findDocPointers", () => {
    // The shapes the backlog used: a title from a file name, and a section
    // label. Missing either lets the habit back in.
    it("finds a title built from a file name and a section label", () => {
      expect(findDocPointers(" * the lamp warm up timeout plan).")).toEqual([
        "the lamp warm up timeout plan",
      ]);
      expect(findDocPointers("the tile cache lru bound followup")).toEqual([
        "the tile cache lru bound followup",
      ]);
      expect(
        findDocPointers("per the 2026-03-14 tile-cache split plan"),
      ).toEqual(["the 2026-03-14 tile-cache split plan"]);
      expect(findDocPointers("(plan §4.1: the 20 worst); Plan §2")).toEqual([
        "plan §",
        "Plan §",
      ]);
    });

    // The commonest shape: a plan named by its file's date, often with the
    // title on the line before ("(round-2 plan" / "2026-03-09-1415 M2b)").
    it("finds a plan named by its date, and a bare dated name", () => {
      expect(findDocPointers("(lamp perf plan 2026-03-02, M4)")).toEqual([
        "plan 2026-03-02",
      ]);
      expect(
        findDocPointers(" * 2026-03-09-1415 M2b). Built per-file"),
      ).toEqual(["2026-03-09-1415"]);
      expect(findDocPointers("(editor plan 2026-03-11-0830, D7)")).toEqual([
        "plan 2026-03-11-0830",
      ]);
    });

    // The reverse order is the commoner one: the date first, then the title.
    it("finds a plan named after its date", () => {
      expect(
        findDocPointers("see 2026-03-21 merge-cache-and-index-slices plan"),
      ).toEqual(["2026-03-21 merge-cache-and-index-slices plan"]);
      expect(findDocPointers("(2026-03-30 rollout plan)")).toEqual([
        "2026-03-30 rollout plan",
      ]);
      expect(findDocPointers("since 2026-07-25 the watch runs")).toEqual([]);
    });

    // A section number with no title beside it is the same dead end; a
    // section of a standard or of a file in the tree is a real reference.
    it("finds a bare section label, but not one of a standard or a file here", () => {
      expect(
        findDocPointers("to drive the phase gate (§4.7) during replay"),
      ).toEqual(["§4.7"]);
      expect(
        findDocPointers("'tracking-quality field recordings (§3)',"),
      ).toEqual(["§3"]);
      expect(
        findDocPointers("Vectors are RFC 4648 §10 with padding stripped"),
      ).toEqual([]);
      expect(
        findDocPointers("per the W3C DeviceOrientation spec §3.1."),
      ).toEqual([]);
      expect(findDocPointers("see [CLA §8](CLA.md#8)")).toEqual([]);
      expect(findDocPointers("(see `gps-event-markers.ts` §3).")).toEqual([]);
      expect(findDocPointers("// §Invariants.")).toEqual([]);
    });

    // Every keyword in the section exemption must anchor at a word boundary
    // so a word that merely ends in "cla", "eula", "spec", or "rfc" cannot
    // hide a bare section pointer.
    it("does not exempt words that only end in an exempt keyword before a section label", () => {
      expect(findDocPointers("xyzcla §3")).toEqual(["§3"]);
      expect(findDocPointers("fooeula §2")).toEqual(["§2"]);
      expect(findDocPointers("openapi_spec §3")).toEqual(["§3"]);
      expect(findDocPointers("XRFC 4648 §10")).toEqual(["§10"]);
    });

    // A title is a pointer wherever it stands in the sentence, not only at
    // the end of a clause.
    it("finds a title in the middle of a sentence", () => {
      expect(
        findDocPointers(
          "// Step 3 of the 2026-03-21 cache-merge plan replaces the",
        ),
      ).toEqual(["the 2026-03-21 cache-merge plan"]);
    });

    // An article ends the word run, so the title is the one after the last
    // "the", and a sentence with two of them is not read as one title.
    it("keeps articles out of a title", () => {
      expect(
        findDocPointers("the defect the lamp rig feedback reported"),
      ).toEqual(["the lamp rig feedback"]);
      expect(findDocPointers("the writer accepts the document")).toEqual([]);
      expect(findDocPointers("the reader skips a stale review")).toEqual([]);
    });

    // A file name of one hyphenated word is still a file name; one bare
    // word ("the summary plan") is prose and stays out. With one word the
    // kind must be one that nearly always names a document.
    it("finds a title of one hyphenated word", () => {
      expect(findDocPointers("per the lamp-rig plan, the")).toEqual([
        "the lamp-rig plan",
      ]);
      expect(findDocPointers("See §3.1 of the lamp-rig doc")).toEqual([
        "§3.1",
        "the lamp-rig doc",
      ]);
      expect(findDocPointers("keeps the summary plan small")).toEqual([]);
      expect(
        findDocPointers("Causes named in the on-screen summary: the three"),
      ).toEqual([]);
    });

    // A guard that flags ordinary prose gets worked around by rewording good
    // comments; these are the false positives the backlog showed.
    it("leaves a doc heading and a describing type word alone", () => {
      expect(
        findDocPointers(
          "# Tile cache: the one eviction pass is not bounded - followup",
        ),
      ).toEqual([]);
      expect(
        findDocPointers(
          "the red snapshot polyline the same way the summary map does.",
        ),
      ).toEqual([]);
      expect(
        findDocPointers(
          "returns the run max as p100 and the plan percentiles in order",
        ),
      ).toEqual([]);
      expect(
        findDocPointers("keeps the live and summary maps in step"),
      ).toEqual([]);
    });

    // A doc that is in the tree is linked by its file name, which carries
    // the date followed by the title: a path, not a pointer.
    it("leaves the file name of a doc in the tree alone", () => {
      // Built at run time, so the outside-path guard sees no literal dead link.
      const named = [
        "2026-03-09-1415",
        "lamp-rig-re-run-path-followup.md",
      ].join("-");
      expect(findDocPointers(`\`docs/${named}\``)).toEqual([]);
      expect(findDocPointers(`[note](${named})`)).toEqual([]);
    });
  });

  describe("isCleaned", () => {
    // The list is the guard's whole scope: a pending folder must stay out
    // until its batch lands, and a file entry must not cover its neighbours.
    const cleaned = [
      { path: "Pkg/", pending: ["src/ar/"] },
      { path: "Other/README.md", pending: [] },
    ];

    it("holds a listed folder except its pending folders", () => {
      expect(isCleaned("Pkg/src/utils/a.ts", cleaned)).toBe(true);
      expect(isCleaned("Pkg/CHANGELOG.md", cleaned)).toBe(true);
      expect(isCleaned("Pkg/src/ar/a.ts", cleaned)).toBe(false);
      expect(isCleaned("Pkg2/src/a.ts", cleaned)).toBe(false);
    });

    it("holds a listed file and nothing beside it", () => {
      expect(isCleaned("Other/README.md", cleaned)).toBe(true);
      expect(isCleaned("Other/README.md.bak", cleaned)).toBe(false);
      expect(isCleaned("Other/docs/a.md", cleaned)).toBe(false);
    });

    it("keeps a pending file out and nothing beside it", () => {
      const withFile = [{ path: "Pkg/", pending: ["design.css"] }];
      expect(isCleaned("Pkg/design.css", withFile)).toBe(false);
      expect(isCleaned("Pkg/design.css.bak", withFile)).toBe(true);
      expect(isCleaned("Pkg/design.css/a.css", withFile)).toBe(true);
    });
  });

  describe("scanCleaned", () => {
    // The failure message must name file and line, so a new pointer is found
    // from the message alone.
    it("reports file, line and phrase, and skips non-text and unreadable files", () => {
      const texts = {
        "Pkg/a.ts": "// ok\n// see the night mode dimmer plan\n",
        "Pkg/b.png": "the night mode dimmer plan",
      };
      const read = (file) => {
        if (!(file in texts)) throw new Error("ENOENT");
        return texts[file];
      };
      const cleaned = [{ path: "Pkg/", pending: [] }];
      expect(
        scanCleaned(["Pkg/a.ts", "Pkg/b.png", "Pkg/gone.md"], cleaned, read),
      ).toEqual(["Pkg/a.ts:2: the night mode dimmer plan"]);
    });

    // A doc file name is a path only when the doc is in the tree; a link
    // to one that is not is the same dead end as a title, found later.
    it("reports a dated doc name that no tracked file has", () => {
      // Built at run time, so the outside-path guard sees no literal dead link.
      const missing = ["2026-03-05", "lamp-rig-plan.md"].join("-");
      const kept = ["2026-10-02-1551", "kept-followup.md"].join("-");
      const texts = {
        "Pkg/a.ts": `// see \`docs/${missing}\` and\n// docs/${kept}\n`,
        [`Pkg/docs/${kept}`]: "# kept\n",
      };
      const cleaned = [{ path: "Pkg/", pending: [] }];
      expect(
        scanCleaned(Object.keys(texts), cleaned, (file) => texts[file]),
      ).toEqual([`Pkg/a.ts:1: docs/${missing} (not in the tree)`]);
    });

    // Exemptions must be bounded and explicit so a whole-file skip cannot
    // hide a real pointer added to a neighbouring file.
    it("skips exempt files and scans their neighbours", () => {
      const texts = {
        "Pkg/guard.test.js": "// see the night mode dimmer plan\n",
        "Pkg/other.test.js": "// see the night mode dimmer plan\n",
      };
      const cleaned = [{ path: "Pkg/", pending: [] }];
      const exempt = [
        { path: "Pkg/guard.test.js", why: "literal test examples" },
      ];
      expect(
        scanCleaned(
          Object.keys(texts),
          cleaned,
          (file) => texts[file],
          Object.keys(texts),
          exempt,
        ),
      ).toEqual(["Pkg/other.test.js:1: the night mode dimmer plan"]);
    });

    // Only this guard file itself is exempt: its header comments and unit
    // tests carry literal examples of every pointer shape.
    it("exempts only this guard file", () => {
      expect(EXEMPT.map((entry) => entry.path)).toEqual([
        "tests/repo-config/private-doc-titles.test.js",
      ]);
    });
  });

  describe("scanWrapped", () => {
    // Comments are wrapped at a fixed width, so a title breaks over two lines
    // as often as not; read line by line, neither half looks like a pointer.
    it("finds a pointer wrapped over a line break, at the line it starts on", () => {
      const texts = {
        "Pkg/a.ts":
          "/** See the lamp warm\n * up timeout plan for why. */\n// (lamp plan\n// 2026-03-02, step 4)\n",
        "Pkg/b.md": "- kept as the night mode\n  dimmer followup says\n",
        "Pkg/c.css": "/* per the lamp\n   warm up plan */\n",
        "Pkg/d.html": "<p>see the lamp\n  warm up plan</p>\n",
        "Pkg/e.yml": "# per the lamp\n# warm up plan\n",
        "Pkg/f.md": "> see the lamp\n> warm up plan\n",
        "Pkg/g.ts": "run(); // see the lamp\n// warm up plan\n",
      };
      const cleaned = [{ path: "Pkg/", pending: [] }];
      expect(
        scanWrapped(Object.keys(texts), cleaned, (file) => texts[file]),
      ).toEqual([
        "Pkg/a.ts:1: the lamp warm up timeout plan",
        "Pkg/a.ts:3: plan 2026-03-02",
        "Pkg/b.md:1: the night mode dimmer followup",
        "Pkg/c.css:1: the lamp warm up plan",
        "Pkg/d.html:1: the lamp warm up plan",
        "Pkg/e.yml:1: the lamp warm up plan",
        "Pkg/f.md:1: the lamp warm up plan",
        "Pkg/g.ts:1: the lamp warm up plan",
      ]);
    });

    // Joining lines must not invent a sentence nobody wrote, nor report a
    // second time a pointer that stands whole on one line.
    it("joins only lines of one paragraph, and leaves a whole title to the line scan", () => {
      const texts = {
        "Pkg/a.ts":
          "// keeps the lamp warm\n//\n// plan the next step\n" +
          "// drops the lamp warm\nplan();\n" +
          "// the night mode dimmer plan\n// review it\n",
        "Pkg/b.md":
          "- cools the lamp warm\n- plan the next step\n\n" +
          "# Cools the lamp warm\nplan the next step\n\n" +
          "| the lamp warm |\n| plan the next |\n",
      };
      const cleaned = [{ path: "Pkg/", pending: [] }];
      expect(
        scanWrapped(Object.keys(texts), cleaned, (file) => texts[file]),
      ).toEqual([]);
    });

    // Two halves of a prose sentence meet at a break far more often than two
    // halves of a title; flagging them would have good comments reworded.
    it("leaves prose that only reads like a title across the break", () => {
      const texts = {
        "Pkg/a.ts":
          "// the engine paces\n// notes by the clock\n" +
          "// the one stage this\n// plan leaves alone\n" +
          "// the kind of defect that survives\n// review\n",
      };
      const cleaned = [{ path: "Pkg/", pending: [] }];
      expect(
        scanWrapped(Object.keys(texts), cleaned, (file) => texts[file]),
      ).toEqual([]);
    });
  });

  // Reads every text file under CLEANED: several seconds on a quiet machine,
  // so Vitest's default 5 s timeout is too tight under parallel gate load.
  it("the cleaned paths carry no pointer to a document outside the tree", () => {
    const tracked = trackedFiles();
    // A renamed path or a typo would match no file and pass while it checks
    // nothing, so each cleaned and exempt entry must still name tracked files.
    for (const { path } of [...CLEANED, ...EXEMPT]) {
      const matched = tracked.some((file) =>
        isCleaned(file, [{ path, pending: [] }]),
      );
      expect(matched, `${path} matches no tracked file`).toBe(true);
    }
    // A hit names its file and line: state the reason in words, cut the
    // pointer when the sentence reads complete without it, or link the doc
    // when it is in this repository, by its path rather than such a title.
    const files = trackedFiles(...CLEANED.map(({ path }) => path));
    expect(scanCleaned(files, CLEANED, readTracked, tracked)).toEqual([]);
  }, 30_000);

  it("the cleaned paths carry no pointer wrapped over a line break, except the counted backlog", () => {
    const files = trackedFiles(...CLEANED.map(({ path }) => path));
    const hits = scanWrapped(files, CLEANED, readTracked);
    const pending = hits.filter((hit) =>
      WRAPPED_PENDING.some((path) => hit.startsWith(path)),
    );
    expect(hits.filter((hit) => !pending.includes(hit))).toEqual([]);
    expect(pending.length, pending.join("\n")).toBeLessThanOrEqual(
      WRAPPED_BACKLOG,
    );
  }, 30_000);
});
