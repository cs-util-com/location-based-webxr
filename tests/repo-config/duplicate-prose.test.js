// Unit tests of the duplicate-prose detector.
//
// Why these tests matter: a rule written in two files drifts, because the
// next edit changes one copy and leaves the other. The detector is meant to
// find such a copy whatever Markdown dress it wears (emphasis, a link, a
// different line wrap, a capital letter), while a quoted command or a short
// common phrase must not count as shared prose, or the guard would block
// files that copy nothing.

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MIN_TOKENS,
  HEADING_ALLOWANCE,
  STRUCTURAL_ALLOWANCES,
  TRIGGER_ALLOWANCE,
  findDuplicateProse,
  formatRuns,
  tokenizeMarkdown,
} from './duplicate-prose.js';

const RULE = 'A flaky or slow test is first cut to what it must prove before any timeout is raised';
const words = (text) => tokenizeMarkdown(text).tokens.map((tok) => tok.t);

describe('tokenizeMarkdown', () => {
  it('lower-cases words and drops emphasis, link syntax and punctuation', () => {
    // Why: these are the forms a copied sentence takes when it is pasted
    // into another file and restyled; none may change the tokens.
    expect(words('**Read** the [whole file](docs/a.md), _then_ ~~act~~!')).toEqual([
      'read',
      'the',
      'whole',
      'file',
      'then',
      'act',
    ]);
  });

  it('keeps a link text that wraps across lines, without its target', () => {
    expect(words('see the [rules\nfile](https://example.com/rules) now')).toEqual(['see', 'the', 'rules', 'file', 'now']);
  });

  it('counts a code span as one token, case and inner spaces kept', () => {
    // Why: a quoted command shared by two files is a reference, not a copy
    // of prose, so it must weigh one word, not five.
    expect(words('run `pnpm   run test:unit <file>` first')).toEqual(['run', '`pnpm run test:unit <file>`', 'first']);
  });

  it('counts each fenced code line as one token and drops the fences', () => {
    expect(words('Run:\n\n```bash\npnpm install\npnpm test\n```\n\nDone.')).toEqual([
      'run',
      '`pnpm install`',
      '`pnpm test`',
      'done',
    ]);
  });

  it('keeps lines starting with # inside a fenced code block in the body region', () => {
    // Why: a shell or script comment inside a fenced code block is not a
    // Markdown heading; tagging it as `heading` would let duplicated fenced
    // comments slip past the detector via the heading allowance.
    const { tokens } = tokenizeMarkdown('```bash\n# Install dependencies\npnpm install\n```\n\n# Real Heading\n');
    expect(tokens.map((tok) => `${tok.t}@${tok.line}:${tok.region}`)).toEqual([
      '`# Install dependencies`@2:body',
      '`pnpm install`@3:body',
      'real@6:heading',
      'heading@6:heading',
    ]);
  });

  it('keeps the description and trigger of front matter and drops the rest', () => {
    const { tokens, skillName } = tokenizeMarkdown(
      '---\nname: my-skill\ndescription: Rules for X.\nwhen_to_use: Before X.\nmodel: opus\n---\n\n# Title\n\nBody text.',
    );
    expect(skillName).toBe('my-skill');
    expect(tokens.map((tok) => `${tok.t}@${tok.line}:${tok.region}`)).toEqual([
      'rules@3:front-matter',
      'for@3:front-matter',
      'x@3:front-matter',
      'before@4:front-matter',
      'x@4:front-matter',
      'title@8:heading',
      'body@10:body',
      'text@10:body',
    ]);
  });

  it('keeps hyphenated when-to-use front matter alongside when_to_use', () => {
    // Why: the front-matter key pattern accepts hyphens, so a skill written
    // with `when-to-use` must be checked for duplicate prose just like
    // `when_to_use`, rather than silently dropped.
    const { tokens, skillName } = tokenizeMarkdown(
      '---\nname: my-skill\nwhen-to-use: Before editing\n  any rule file.\n---\n\nBody.',
    );
    expect(skillName).toBe('my-skill');
    expect(tokens.map((tok) => `${tok.t}@${tok.line}:${tok.region}`)).toEqual([
      'before@3:front-matter',
      'editing@3:front-matter',
      'any@4:front-matter',
      'rule@4:front-matter',
      'file@4:front-matter',
      'body@7:body',
    ]);
  });

  it('keeps line numbers right after a code span that spans two lines', () => {
    const { tokens } = tokenizeMarkdown('one `two\nthree` four\nfive');
    expect(tokens.map((tok) => tok.line)).toEqual([1, 1, 2, 3]);
  });

  it('keeps line numbers right after decomposed accented letters', () => {
    // Why: normalising to composed letters shortens the text; if that
    // happened after line counting, every later token would point at an
    // earlier line than its own.
    const { tokens } = tokenizeMarkdown(`${'café '.repeat(10)}\nnext`);
    expect(tokens.at(-1)).toMatchObject({ t: 'next', line: 2 });
  });

  it('drops HTML tags and link reference definitions', () => {
    expect(words('<a id="x"></a>Gate text\n\n[ref]: https://example.com/a')).toEqual(['gate', 'text']);
  });

  it('rejects a non-string text', () => {
    expect(() => tokenizeMarkdown(undefined)).toThrow(TypeError);
  });
});

describe('findDuplicateProse', () => {
  it('finds a sentence copied between two files, with both locations', () => {
    const { runs } = findDuplicateProse([
      { path: 'a.md', text: `# A\n\nIntro line.\n\n${RULE}.\n` },
      { path: 'b.md', text: `Other words here.\nAnd ${RULE} as well.\n` },
    ]);
    expect(runs).toHaveLength(1);
    expect(runs[0].length).toBe(18);
    expect(runs[0].a).toMatchObject({ path: 'a.md', line: 5, endLine: 5, region: 'body' });
    expect(runs[0].b).toMatchObject({ path: 'b.md', line: 2, endLine: 2 });
    expect(formatRuns(runs)).toBe(`a.md:5 and b.md:2 share 18 words: "${RULE.toLowerCase()}"`);
  });

  it('finds the copy through emphasis, a link, a new line wrap and capitals', () => {
    // Why: restyling is how a copy usually looks; it must not hide one.
    const restyled =
      'A **FLAKY** or slow test is\nfirst cut to [what it must prove](x.md)\nbefore _any_ timeout is Raised.';
    const { runs } = findDuplicateProse([
      { path: 'a.md', text: RULE },
      { path: 'b.md', text: restyled },
    ]);
    expect(runs.map((r) => r.length)).toEqual([18]);
    expect(runs[0].b).toMatchObject({ line: 1, endLine: 3 });
  });

  it('finds a run repeated inside one file, but not an overlap with itself', () => {
    expect(findDuplicateProse([{ path: 'a.md', text: `${RULE}.\n\nLater: ${RULE}.` }]).runs).toHaveLength(1);
    const periodic = Array.from({ length: 30 }, () => 'go').join(' ');
    // 30 equal words: no run may overlap its own copy, so 15 is the longest.
    expect(findDuplicateProse([{ path: 'a.md', text: periodic }]).runs.map((r) => r.length).reduce((x, y) => Math.max(x, y))).toBe(15);
  });

  it('does not report a run shorter than minTokens', () => {
    const shared = RULE.split(' ').slice(0, 9).join(' ');
    const files = [
      { path: 'a.md', text: `Alpha ${shared} omega.` },
      { path: 'b.md', text: `Beta ${shared} sigma.` },
    ];
    expect(findDuplicateProse(files, { minTokens: 10 }).runs).toEqual([]);
    expect(findDuplicateProse(files, { minTokens: 9 }).runs.map((r) => r.length)).toEqual([9]);
  });

  it('weighs a shared command as one token, so it does not make a run', () => {
    const cmd = '`CI=1 VITEST_MAX_WORKERS=4 GATE_SKIP_BROWSER_STAGES=1 pnpm run test:changed --all`';
    const { runs } = findDuplicateProse(
      [
        { path: 'a.md', text: `Before a commit run ${cmd} at the root.` },
        { path: 'b.md', text: `Our gate is ${cmd} and nothing else.` },
      ],
      { minTokens: 3 },
    );
    expect(runs).toEqual([]);
  });

  it('reports each pair of copies once, as one maximal run', () => {
    const { runs } = findDuplicateProse([
      { path: 'a.md', text: RULE },
      { path: 'b.md', text: RULE },
      { path: 'c.md', text: RULE },
    ]);
    expect(runs.map((r) => `${r.a.path}-${r.b.path}:${r.length}`)).toEqual(['a.md-b.md:18', 'a.md-c.md:18', 'b.md-c.md:18']);
  });

  it('uses the measured default run length', () => {
    // Why: the sidecar's sweep chose this value; a change must update it.
    expect(DEFAULT_MIN_TOKENS).toBe(8);
  });

  it('validates its inputs', () => {
    expect(() => findDuplicateProse('a.md')).toThrow(TypeError);
    expect(() => findDuplicateProse([{ path: 'a.md' }])).toThrow(TypeError);
    expect(() => findDuplicateProse([], { minTokens: 1 })).toThrow(RangeError);
    expect(() => findDuplicateProse([], { minTokens: 2.5 })).toThrow(RangeError);
  });
});

describe('structural allowances', () => {
  const title = 'How the detector finds a sentence that two rule files share today';

  it('allows a run that lies in a heading on both sides', () => {
    const files = [
      { path: 'a.md', text: `## ${title}\n\nBody.` },
      { path: 'b.md', text: `# ${title}\n\nOther body.` },
    ];
    const { runs, allowed } = findDuplicateProse(files);
    expect(runs).toEqual([]);
    expect(allowed.map((r) => r.allowance)).toEqual([HEADING_ALLOWANCE.name]);
    expect(findDuplicateProse(files, { allowances: [] }).runs).toHaveLength(1);
  });

  it('reports a heading copied into body text', () => {
    // Why: a long heading restated as a sentence elsewhere is a second copy
    // of what it says; only a title repeated as a title is structural.
    const { runs } = findDuplicateProse([
      { path: 'a.md', text: `## ${title}\n\nBody.` },
      { path: 'b.md', text: `As we said: ${title}.` },
    ]);
    expect(runs).toHaveLength(1);
  });

  it('does not treat repeated # comments inside fenced code blocks as allowed headings', () => {
    // Why: the heading allowance only permits repeated ATX headings; fenced
    // code comments starting with # are body tokens and must still be reported
    // when repeated across files.
    const fence = '```bash\n# First step\n# Second step\n```';
    const { runs, allowed } = findDuplicateProse(
      [
        { path: 'a.md', text: fence },
        { path: 'b.md', text: fence },
      ],
      { minTokens: 2 },
    );
    expect(allowed).toEqual([]);
    expect(runs).toHaveLength(1);
    expect(runs[0].a.region).toBe('body');
  });

  it('allows a skill trigger on a line naming the skill, not in its own body', () => {
    const trigger = 'Before writing or changing production code or a sidecar in either repository';
    const skill = {
      path: 'skills/prod/SKILL.md',
      text: `---\nname: prod-code\nwhen_to_use: ${trigger}.\n---\n\n# Prod\n\nRead this file whole ${trigger.toLowerCase()}.\n`,
    };
    const index = { path: 'AGENTS.md', text: `- **${trigger}:** skill \`prod-code\`.\n` };
    const { runs, allowed } = findDuplicateProse([skill, index]);
    expect(allowed.map((r) => `${r.a.region}-${r.b.path}:${r.allowance}`)).toEqual([
      `front-matter-AGENTS.md:${TRIGGER_ALLOWANCE.name}`,
    ]);
    // The body's restatement is a second copy, against both other homes.
    expect(runs.map((r) => `${r.a.path}:${r.a.line}-${r.b.path}:${r.b.line}`).sort()).toEqual([
      'skills/prod/SKILL.md:3-skills/prod/SKILL.md:8',
      'skills/prod/SKILL.md:8-AGENTS.md:1',
    ]);
  });

  it('still reports the trigger copied onto a line that does not name the skill', () => {
    // Why: the allowance is tied to where a skill is listed, so it cannot
    // become a blanket pass for any copy of front-matter prose.
    const trigger = 'Before writing or changing production code or a sidecar in either repository';
    const { runs } = findDuplicateProse([
      { path: 's/SKILL.md', text: `---\nname: prod-code\ndescription: ${trigger}.\n---\n` },
      { path: 'other.md', text: `${trigger}, read the guide.` },
    ]);
    expect(runs).toHaveLength(1);
    expect(runs[0].a.region).toBe('front-matter');
  });

  it('needs the skill name as a whole word, not inside a longer name', () => {
    // Why: a line listing `prod-code` does not list a skill named `prod`, so
    // the trigger of `prod` copied onto it is a copy, not a listing.
    const trigger = 'Before writing or changing production code or a sidecar in either repository';
    const { runs } = findDuplicateProse([
      { path: 's/SKILL.md', text: `---\nname: prod\ndescription: ${trigger}.\n---\n` },
      { path: 'AGENTS.md', text: `- **${trigger}:** skill \`prod-code\`.\n` },
    ]);
    expect(runs).toHaveLength(1);
  });

  it('lists the two structural allowances and no sentence list', () => {
    expect(STRUCTURAL_ALLOWANCES.map((al) => al.name)).toEqual(['heading', 'skill trigger']);
  });
});
