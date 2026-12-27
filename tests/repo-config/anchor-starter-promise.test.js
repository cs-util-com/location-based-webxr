// Repo-meta test: no text about the anchor starter promises an exact position.
//
// Why this test matters: a shared link carries the position one phone measured,
// and the phone that opens it adds its own GPS error, so two people can see the
// marker metres apart. A visitor who was promised "the exact same spot" reads
// that as a bug. The promise is repeated in files of several packages, so
// correcting one of them leaves the others standing.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { describe, it, expect } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** An exact word before a place word, "the same (physical) spot", or "its real-world spot". */
const EXACT_PLACE =
  /\b(?:exact(?:ly)?|precise(?:ly)?)\s+(?:the\s+)?(?:same\s+)?(?:physical\s+)?(?:spot|place|position|location)\b|\bsame\s+(?:physical\s+)?spot\b|\breal-world\s+spot\b/i;

/** The text of a file, or of every part of it that is about the starter. */
const TEXTS = [
  { name: 'starter page', file: 'GpsPlusSlamJs_AnchorStarter/index.html' },
  { name: 'starter README', file: 'GpsPlusSlamJs_AnchorStarter/README.md' },
  {
    name: 'starter package description',
    file: 'GpsPlusSlamJs_AnchorStarter/package.json',
  },
  {
    name: 'starter messages in AR',
    file: 'GpsPlusSlamJs_AnchorStarter/src/placement-view.ts',
  },
  {
    name: 'design catalog copies',
    file: 'GpsPlusSlamJs_DesignSystem/index.html',
    part: /Place a marker in the real world[\s\S]*?<\/p>/g,
  },
  {
    name: 'landing demo card',
    file: 'GpsPlusSlamJs_Landing/index.html',
    part: /<strong>Anchor Starter Demo<\/strong>[\s\S]*?<\/a>/g,
  },
  {
    name: 'llms.txt line',
    file: 'GpsPlusSlamJs_Landing/public/llms.txt',
    part: /^- \[Anchor Starter\].*$/gm,
  },
];

describe('the anchor starter promises GPS accuracy, not an exact spot', () => {
  it.each(TEXTS)('$name', ({ file, part }) => {
    const whole = readFileSync(join(repoRoot, file), 'utf-8');
    const texts = part === undefined ? [whole] : (whole.match(part) ?? []);
    expect(texts, `${file} no longer has the part this test reads`).not.toHaveLength(0);
    // Line breaks inside a sentence must not hide the phrase.
    expect(texts.join(' ').replace(/\s+/g, ' ')).not.toMatch(EXACT_PLACE);
  });

  it('recognises the wordings it exists to stop', () => {
    expect('it reappears at the exact same spot').toMatch(EXACT_PLACE);
    expect('puts it back at the same physical spot').toMatch(EXACT_PLACE);
    expect('at the exact physical spot').toMatch(EXACT_PLACE);
    expect('Your saved anchor is shown at its real-world spot.').toMatch(EXACT_PLACE);
    expect('at about the same place, as close as GPS allows').not.toMatch(EXACT_PLACE);
  });
});
