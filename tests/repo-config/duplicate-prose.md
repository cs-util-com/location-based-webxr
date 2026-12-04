# duplicate-prose.js

## Purpose

Finds prose that Markdown files share: every run of `minTokens` or more consecutive words found in two files, or twice in one file, with both locations. A rule written in two places drifts, because a later edit changes one copy and not the other. The detector finds such copies from the text alone, so there is no hand-kept list of sentences to watch and rewording a rule needs no second edit.

It catches copies, not paraphrases: a sentence reworded or with one word changed in its middle leaves two shorter runs, which may fall under the limit (see the sweep below).

## Public API

- `findDuplicateProse(files, { minTokens?, allowances? })`
  - `files`: an array of `{ path, text }`; the text is Markdown.
  - `minTokens`: the shortest run reported; an integer of at least 2; default `DEFAULT_MIN_TOKENS` (8).
  - `allowances`: an array of `{ name, allows(run) }`; default `STRUCTURAL_ALLOWANCES`. A run that one of them allows is moved to `allowed`.
  - Returns `{ runs, allowed }`. A run is `{ length, text, a, b }`: `text` is the normalised tokens joined by spaces, and each side is `{ path, line, endLine, region, skillName, lines }` (1-based lines; `region` is `front-matter`, `heading`, `body`, or `mixed` when the run crosses regions; `skillName` is the file's front-matter `name` or null; `lines` is the raw text of the lines the run spans). An allowed run also carries `allowance`, the allowing rule's name. Both lists are sorted by location.
  - Throws `TypeError` for a non-array or an entry without a string `path` and `text`, `RangeError` for a bad `minTokens`.
- `tokenizeMarkdown(text)`: `{ tokens, skillName }`, each token `{ t, line, region }`. Throws `TypeError` for a non-string.
- `formatRuns(runs)`: one line per run, both locations and the run, for a failure message.
- `HEADING_ALLOWANCE`, `TRIGGER_ALLOWANCE`, `STRUCTURAL_ALLOWANCES`: the structural allowances below.
- `DEFAULT_MIN_TOKENS`: 8, chosen from the sweep below.

## Normalisation

- Line endings become `\n`; text is NFC-normalised and a typographic apostrophe becomes a plain one, before anything is masked or counted, so line numbers stay right after decomposed letters.
- **Front matter** (a `---` block at the very start): the delimiters and keys go; the values of `description`, `when_to_use` and `when-to-use` (with their indented continuation lines) stay as prose in region `front-matter`; `name` gives `skillName`; every other key is dropped.
- **Code is one token:** each line of a fenced code block, and each code span (which may wrap, but not across a blank line), becomes a single token, its inner whitespace collapsed and its case kept. A quoted command shared by two files therefore weighs one word, so it cannot by itself make a run.
- HTML tags and link reference definitions go; a link or image keeps only its text, also when the text wraps across lines.
- Words are runs of letters and digits, joined by an inner `'`, `.`, `_`, `/` or `-` (`test:unit` is two words, `re-run` one); everything else (emphasis marks, list markers, `#`, table pipes, punctuation) is dropped, and words are lower-cased. So emphasis, links, line wrapping and capitals cannot hide a copy.
- A token's region is `heading` on an ATX heading line, `front-matter` inside front matter, otherwise `body`.

## Invariants

- Each pair of occurrences is reported once, as one maximal run from its first shared token. A sentence in three files gives three runs, one per pair.
- Inside one file a run never overlaps its own copy: its length is capped at the distance between the two starts.
- Pure: no file system access; the caller reads the files.
- Cost: one map of every `minTokens`-gram, then pairs per shared gram. About 30 rule files of 2 to 30 KB each take well under a second per call.

## Structural allowances

Only two, both structural, neither a list of sentences:

- `heading`: a run that lies wholly inside a heading on both sides. Titles repeat by design; a heading restated as body text elsewhere is a copy and is reported.
- `skill trigger`: a run whose one side lies wholly in a skill's front matter (`description`, `when_to_use` or `when-to-use`) and whose other side is in another file, on lines that name the skill (its front-matter `name`, as a whole word: `prod-code` does not name `prod`). A trigger is meant to be stated where the skill is listed too. The skill's own body restating its trigger is NOT allowed: that is a second copy.

## The recall sweep, and why N is 8

Measured over `CONTRIBUTING.md`, `.github/claude-review-guidelines.md` and `README.md` as they stood before the rules moved into `AGENTS.md`. Each sample is the first L words of a real sentence of one of these files (skipping cuts that would leave a code span, bold or link open), injected as a new paragraph at a random blank line (outside code blocks) of each other file, with one word set in bold and a line break at a random word. A sample counts as found when a reported run covers the injected lines and has its other side in the source file. The second half changes the middle word of the sample before injecting it.

| sample                  | n   | N=6 | N=8 | N=10 | N=12 | N=15 |
| ----------------------- | --- | --- | --- | ---- | ---- | ---- |
| verbatim, L=5           | 298 | 1%  | 0%  | 0%   | 0%   | 0%   |
| verbatim, L=8           | 256 | 98% | 67% | 0%   | 0%   | 0%   |
| verbatim, L=12          | 192 | 98% | 98% | 97%  | 66%  | 0%   |
| verbatim, L=20          | 90  | 98% | 98% | 98%  | 98%  | 98%  |
| one word changed, L=5   | 298 | 0%  | 0%  | 0%   | 0%   | 0%   |
| one word changed, L=8   | 256 | 0%  | 0%  | 0%   | 0%   | 0%   |
| one word changed, L=12  | 192 | 76% | 0%  | 0%   | 0%   | 0%   |
| one word changed, L=20  | 90  | 98% | 98% | 62%  | 0%   | 0%   |

- Recall below 100% at L >= N comes from words that are not tokens: a code span counts once, a dash or an arrow not at all, so L raw words give fewer tokens. The 2% missed at L=20 is one sentence made of three code spans (four tokens).
- Reported runs on the three files as they are, without injection: N=6: 3 runs (the licence sentence in `CONTRIBUTING.md` and `README.md`; one phrase of the framework's description in `README.md` and the review guidelines; one table phrase repeated inside `README.md`), N=8 and above: 0. No allowance was needed at any N.
- **N=8** is the smallest limit with no reported run on today's files, and it finds 98% of copied 12-word sentences, two thirds of copied 8-word ones, and a 20-word sentence with one word changed. N=10 would keep the 12-word recall (97%) but lose every 8-word copy and a third of the edited 20-word ones; N=6 adds the three runs above, each a phrase two files may legitimately share.
- **What would change the choice:** a reported run at N=8 on a rule file that is not a copy (two independently written sentences sharing 8 words), more than a handful of times; then N=10 is the next choice, at the recall cost above. Short rules (under about 10 words) and paraphrases are outside what any N here can hold: a key phrase pinned in its one home, with a check that it is absent from every other rule file, holds those.

## Overlaps between the rule files

None: `CONTRIBUTING.md` and the review guidelines state no rule themselves and point at `AGENTS.md`, and `agent-rules.test.js` runs the detector over every rule file with no run reported. A paraphrase stays outside what the detector sees; the pinned phrases of `agent-rules.test.js` hold the rules whose paraphrase would be expensive.

## Known limits

- A wide table whose rows repeat the same cells can show as a run repeated inside one file; table rows are not yet split into cells.
- A paraphrase or a sentence with a word changed in its middle (see the sweep above).

## Examples

```js
import { findDuplicateProse, formatRuns } from './duplicate-prose.js';

const { runs } = findDuplicateProse([
  { path: 'a.md', text: readFileSync('a.md', 'utf8') },
  { path: 'b.md', text: readFileSync('b.md', 'utf8') },
]);
if (runs.length > 0) throw new Error(formatRuns(runs));
```

## Tests

- `duplicate-prose.test.js`: tokenisation (emphasis, links across lines, code spans and fenced lines as one token, `#` lines inside fenced code blocks staying in `body`, front matter including both `when_to_use` and `when-to-use`, line numbers after a wrapped code span and after decomposed letters, HTML and reference definitions), a copy found with both locations, found through restyling, a repeat inside one file without self-overlap, a run under the limit not reported, a shared command not making a run, one run per pair, input validation, both allowances and their limits (a heading copied into body text is reported; `#` lines inside fenced code blocks are not allowed as headings; a skill name must match as a whole word).
- `duplicate-prose.property.test.js`: a run of `minTokens` or more words copied and restyled (emphasis, a link, capitals, line breaks) into another file is always found; two files sharing fewer than `minTokens` consecutive words give no run between them (a filler repeated inside one file may give a self-run, which this property leaves aside); any code span is exactly one token.
- `agent-rules.test.js` runs the detector at the default run length over the rule files of this repository (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, the review guidelines, every skill file, nested `AGENTS.md` and `CLAUDE.md`, and any `.claude/agents/` or `.claude/rules/` file).
