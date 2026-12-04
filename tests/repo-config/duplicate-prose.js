// Finds prose that two Markdown files share, or that one file repeats: every
// run of `minTokens` or more consecutive words found in two places. A rule
// written in two places drifts, because a later edit changes one copy and
// not the other; this finds the copies without a hand-kept list of the
// sentences to watch. The normalisation, the structural allowances and the
// measured choice of the default run length are in `duplicate-prose.md`.

/**
 * The run length the guard uses unless a caller asks for another: chosen
 * from the recall sweep and the false-positive count recorded in the
 * sidecar (a copied sentence of 12 words is found, and no shared run of this
 * length in the measured rule files is anything but a real copy).
 */
export const DEFAULT_MIN_TOKENS = 8;

/** Front-matter keys whose values are prose an agent reads. */
const PROSE_KEYS = new Set(['description', 'when_to_use', 'when-to-use']);

const TOKEN = /\u0000(\d+)\u0000|[\p{L}\p{N}]+(?:['._/-][\p{L}\p{N}]+)*/gu;
const HEADING = /^ {0,3}#{1,6}(\s|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * @typedef {{ path: string, text: string }} ProseFile
 * @typedef {'front-matter' | 'heading' | 'body' | 'mixed'} Region
 * @typedef {{ t: string, line: number, region: Region }} Token
 * @typedef {{
 *   path: string,
 *   line: number,
 *   endLine: number,
 *   region: Region,
 *   skillName: string | null,
 *   lines: string,
 * }} RunSide
 * @typedef {{ length: number, text: string, a: RunSide, b: RunSide }} Run
 * @typedef {(run: Run) => boolean} AllowancePredicate
 * @typedef {{ name: string, allows: AllowancePredicate }} Allowance
 */

/**
 * Reads a YAML front-matter block at the very start of a file. Only the
 * `name` and the prose keys matter; anything else is dropped.
 *
 * @param {string[]} lines
 * @returns {{ end: number, skillName: string | null, keep: Map<number, string> }}
 *   `end` is the index of the closing delimiter (-1 without front matter);
 *   `keep` maps a line index to the prose text kept from it.
 */
function readFrontMatter(lines) {
  const keep = new Map();
  if (lines[0]?.trim() !== '---') return { end: -1, skillName: null, keep };
  const end = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(l));
  if (end < 0) return { end: -1, skillName: null, keep };
  let skillName = null;
  let inProse = false;
  for (let i = 1; i < end; i++) {
    const keyed = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (keyed) {
      inProse = PROSE_KEYS.has(keyed[1]);
      if (keyed[1] === 'name') skillName = keyed[2].trim().replace(/^["']|["']$/g, '') || null;
      if (inProse) keep.set(i, keyed[2]);
    } else if (inProse && /^\s/.test(lines[i])) {
      keep.set(i, lines[i]);
    }
  }
  return { end, skillName, keep };
}

/**
 * Collapses a code span or code line to the text of its one token.
 *
 * @param {string} code
 */
function codeToken(code) {
  return `\`${code.trim().replace(/\s+/g, ' ')}\``;
}

/**
 * Normalises a Markdown file into its word tokens, in order, each with the
 * 1-based line it starts on and the region it belongs to.
 *
 * @param {string} text
 * @returns {{ tokens: Token[], skillName: string | null }}
 */
export function tokenizeMarkdown(text) {
  if (typeof text !== 'string') throw new TypeError('tokenizeMarkdown: text must be a string');
  // Normalised before anything is masked or counted, so the lines the
  // tokens point at are the lines the text was split into.
  const lines = text
    .replace(/\r\n?/g, '\n')
    .normalize('NFC')
    .replace(/[’‘]/g, "'")
    .split('\n');
  const { end: fmEnd, skillName, keep } = readFrontMatter(lines);
  /** @type {string[]} */
  const codes = [];
  const hold = (code) => `\u0000${codes.push(codeToken(code)) - 1}\u0000`;

  // Line by line: front matter keeps only its prose values, a fenced code
  // line becomes one placeholder, a link reference definition is dropped.
  /** @type {string[]} */
  const masked = [];
  /** @type {Region[]} */
  const lineRegion = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i <= fmEnd) {
      masked.push(keep.get(i) ?? '');
      lineRegion.push('front-matter');
      continue;
    }
    const fenceMark = FENCE.exec(line);
    if (fence) {
      if (fenceMark && fenceMark[1][0] === fence[0] && fenceMark[1].length >= fence.length) fence = null;
      masked.push(fence && line.trim() ? hold(line) : '');
      lineRegion.push('body');
    } else if (fenceMark) {
      fence = fenceMark[1];
      masked.push('');
      lineRegion.push('body');
    } else {
      lineRegion.push(HEADING.test(line) ? 'heading' : 'body');
      masked.push(/^ {0,3}\[[^\]]+\]:\s+\S/.test(line) ? '' : line);
    }
  }

  // Across lines, so wrapping cannot split a span or a link: a code span
  // (never across a blank line) becomes one placeholder, keeping its line
  // breaks so later tokens keep their line numbers; HTML tags go; a link or
  // image keeps only its text.
  const prose = masked
    .join('\n')
    .replace(/(`+)((?:(?!\n[ \t]*\n)[\s\S])+?)\1(?!`)/g, (_, _ticks, code) => {
      return hold(code) + '\n'.repeat((code.match(/\n/g) ?? []).length);
    })
    .replace(/<\/?[A-Za-z][^>\n]*>/g, ' ')
    .replace(/!?\[((?:[^\]]|\n)*?)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
    .replace(/\[((?:[^\]]|\n)*?)\]\[[^\]\n]*\]/g, '$1');

  /** @type {Token[]} */
  const tokens = [];
  let line = 1;
  let scanned = 0;
  for (const m of prose.matchAll(TOKEN)) {
    for (let k = scanned; k < m.index; k++) if (prose[k] === '\n') line++;
    scanned = m.index;
    const t = m[1] !== undefined ? codes[Number(m[1])] : m[0].toLowerCase();
    tokens.push({ t, line, region: lineRegion[line - 1] ?? 'body' });
  }
  return { tokens, skillName };
}

/**
 * @param {Token[]} tokens
 * @param {number} from
 * @param {number} length
 * @param {{ path: string, lines: string[], skillName: string | null }} file
 * @returns {RunSide}
 */
function side(tokens, from, length, file) {
  const run = tokens.slice(from, from + length);
  const regions = new Set(run.map((tok) => tok.region));
  const line = run[0].line;
  const endLine = run[run.length - 1].line;
  return {
    path: file.path,
    line,
    endLine,
    region: regions.size === 1 ? run[0].region : 'mixed',
    skillName: file.skillName,
    lines: file.lines.slice(line - 1, endLine).join('\n'),
  };
}

/**
 * A run that lies wholly inside a heading on both sides: titles repeat by
 * design. A heading restated as body text elsewhere is a copy.
 */
export const HEADING_ALLOWANCE = Object.freeze({
  name: 'heading',
  allows: (run) => run.a.region === 'heading' && run.b.region === 'heading',
});

/**
 * A skill's front-matter description or trigger against the line of another
 * file that lists the skill by name: a trigger is meant to be stated where
 * the skill is listed too, so this repeat is structural. The skill's own
 * body restating its trigger is not covered: that is a second copy.
 */
export const TRIGGER_ALLOWANCE = Object.freeze({
  name: 'skill trigger',
  allows: (run) =>
    [
      [run.a, run.b],
      [run.b, run.a],
    ].some(
      ([fm, other]) =>
        fm.region === 'front-matter' &&
        other.region !== 'front-matter' &&
        other.path !== fm.path &&
        fm.skillName !== null &&
        namesWholeWord(other.lines, fm.skillName),
    ),
});

/**
 * Whether `text` names `name` as a whole word: `prod` is not named by
 * `prod-code` or `product`.
 *
 * @param {string} text
 * @param {string} name
 */
function namesWholeWord(text, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`).test(text);
}

/** @type {readonly Allowance[]} */
export const STRUCTURAL_ALLOWANCES = Object.freeze([HEADING_ALLOWANCE, TRIGGER_ALLOWANCE]);

/**
 * Every maximal run of `minTokens` or more consecutive tokens that two files
 * share, or that one file holds twice without overlap, with both locations.
 * A run an allowance accepts goes to `allowed`, tagged with its name.
 *
 * @param {readonly ProseFile[]} files
 * @param {{ minTokens?: number, allowances?: readonly Allowance[] }} [options]
 * @returns {{ runs: Run[], allowed: (Run & { allowance: string })[] }}
 */
export function findDuplicateProse(files, { minTokens = DEFAULT_MIN_TOKENS, allowances = STRUCTURAL_ALLOWANCES } = {}) {
  if (!Array.isArray(files)) throw new TypeError('findDuplicateProse: files must be an array');
  if (!Number.isInteger(minTokens) || minTokens < 2) {
    throw new RangeError(`findDuplicateProse: minTokens must be an integer >= 2, got ${minTokens}`);
  }
  const docs = files.map((f, i) => {
    if (!f || typeof f.path !== 'string' || typeof f.text !== 'string') {
      throw new TypeError(`findDuplicateProse: files[${i}] must be { path: string, text: string }`);
    }
    const { tokens, skillName } = tokenizeMarkdown(f.text);
    return { path: f.path, lines: f.text.replace(/\r\n?/g, '\n').split('\n'), skillName, tokens };
  });

  /** @type {Map<string, [number, number][]>} */
  const shingles = new Map();
  docs.forEach((doc, d) => {
    const words = doc.tokens.map((tok) => tok.t);
    for (let i = 0; i + minTokens <= words.length; i++) {
      const key = words.slice(i, i + minTokens).join('\u0001');
      const at = shingles.get(key);
      if (at) at.push([d, i]);
      else shingles.set(key, [[d, i]]);
    }
  });

  /** @type {Run[]} */
  const runs = [];
  /** @type {(Run & { allowance: string })[]} */
  const allowed = [];
  for (const at of shingles.values()) {
    for (let p = 0; p < at.length; p++) {
      for (let q = p + 1; q < at.length; q++) {
        const [da, i] = at[p];
        const [db, j] = at[q];
        const ta = docs[da].tokens;
        const tb = docs[db].tokens;
        // Report each run once, from its first token: a pair whose previous
        // tokens also match is the inside of a longer run.
        if (i > 0 && j > 0 && ta[i - 1].t === tb[j - 1].t) {
          continue;
        }
        let length = minTokens;
        while (i + length < ta.length && j + length < tb.length && ta[i + length].t === tb[j + length].t) length++;
        if (da === db) length = Math.min(length, j - i);
        if (length < minTokens) continue;
        const run = {
          length,
          text: ta
            .slice(i, i + length)
            .map((tok) => tok.t)
            .join(' '),
          a: side(ta, i, length, docs[da]),
          b: side(tb, j, length, docs[db]),
        };
        const allowance = allowances.find((al) => al.allows(run));
        if (allowance) allowed.push({ ...run, allowance: allowance.name });
        else runs.push(run);
      }
    }
  }
  const order = (r) => [r.a.path, r.a.line, r.b.path, r.b.line];
  const byLocation = (x, y) => {
    const [ox, oy] = [order(x), order(y)];
    for (let k = 0; k < ox.length; k++) if (ox[k] !== oy[k]) return ox[k] < oy[k] ? -1 : 1;
    return 0;
  };
  return { runs: runs.sort(byLocation), allowed: allowed.sort(byLocation) };
}

/**
 * One line per run, for a failure message: both locations and the run.
 *
 * @param {readonly Run[]} runs
 */
export function formatRuns(runs) {
  return runs
    .map((r) => `${r.a.path}:${r.a.line} and ${r.b.path}:${r.b.line} share ${r.length} words: "${r.text}"`)
    .join('\n');
}

