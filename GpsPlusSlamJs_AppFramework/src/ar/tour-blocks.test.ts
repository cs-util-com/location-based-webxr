/**
 * Why this test matters: a station's blocks (a short text, a long text, a
 * picture, a video, a sound, a 3D model, a character) are hand-editable
 * external data with caps that the editor's counters and every reader must
 * apply alike. A cap counted one way in the editor and another in the
 * reader either refuses a file the editor wrote or lets through a text the
 * world view cannot show. So every cap is pinned at N-1, N and N+1, in
 * the unit it is counted in (code points after trimming and collapsing
 * whitespace; UTF-16 units for a long text's body), with combining marks
 * (two code points, one visible character) and surrogate pairs (one code
 * point, two UTF-16 units) - the two places a naive `.length` or a
 * grapheme count would disagree with the rule. Required texts fail the
 * file over their cap; optional ones are left out and reported; every
 * media reference must name an asset of the right kind.
 */

import { describe, expect, it } from 'vitest';

import {
  checkTourBlockText,
  placeTourBlocks,
  readTourBlocks,
  TOUR_BLOCK_TEXT_RULES,
  TOUR_BLOCK_VIEWS,
  TOUR_MODEL_MAX_NOTES,
  TOUR_MODEL_MAX_SECTIONS,
  TOUR_MODEL_SPACE_MAX,
  TOUR_MODEL_WORLD_VIEWS,
  TOUR_WORLD_VIEWS,
  TOUR_CHARACTER_VIEWS,
  TOUR_FREE_BLOCK_VIEWS,
  tourFloorView,
  tourTextCount,
  type TourBlock,
  type TourBlockDrop,
  type TourModelBlock,
} from './tour-blocks';
import { parseTourAssets } from './tour-assets';

class Invalid extends Error {}
const fail = (message: string): never => {
  throw new Invalid(message);
};

const ASSETS = parseTourAssets(
  [
    { id: 'gate', path: 'content/gate.jpg', width: 800, height: 600 },
    { id: 'voice', path: 'content/voice.mp3' },
    { id: 'arch', path: 'content/arch.glb' },
    { id: 'clip', path: 'content/clip.mp4' },
  ],
  { fail }
);

const pose = { position: [1, 0, 2], rotation: [0, 0, 0, 1] };

/** A valid block of each kind (in a view a free block may stand in where
 *  the kind has one). */
const VALID: Record<TourBlock['kind'], Record<string, unknown>> = {
  shortText: {
    id: 'b1',
    kind: 'shortText',
    view: 'pin',
    pose,
    caption: 'Gate',
  },
  longText: {
    id: 'b2',
    kind: 'longText',
    view: 'card',
    pose,
    title: 'History',
    body: 'Once upon a time.',
  },
  picture: {
    id: 'b3',
    kind: 'picture',
    view: 'plane',
    pose,
    image: 'gate',
    widthM: 1,
  },
  video: {
    id: 'b4',
    kind: 'video',
    view: 'card',
    pose,
    video: 'clip',
    transcript: 'A knight walks by.',
  },
  audio: {
    id: 'b5',
    kind: 'audio',
    view: 'card',
    pose,
    audio: 'voice',
    transcript: 'Hello.',
  },
  model: {
    id: 'b6',
    kind: 'model',
    view: 'placed',
    pose,
    asset: 'arch',
    sizeM: 3,
  },
  character: {
    id: 'b7',
    kind: 'character',
    view: 'speak',
    pose,
    name: 'Knight',
    image: 'gate',
    caption: 'I guard this gate.',
  },
};

interface ReadOptions {
  lenient?: boolean;
  shown?: readonly string[];
  drops?: TourBlockDrop[];
}

/** Read and place `blocks` as one station's, every block in a story
 *  unless `shown` says otherwise (`shown` names the blocks in a story). */
function parse(blocks: unknown, options: ReadOptions = {}): TourBlock[] {
  const lenient = options.lenient === true;
  const onDropped = (drop: TourBlockDrop): void => {
    options.drops?.push(drop);
  };
  const read = readTourBlocks(blocks, 'blocks', {
    assets: ASSETS,
    fail,
    lenient,
    onDropped,
  });
  // A block in a story keeps its view; only a free one is placed.
  const shown = new Set(options.shown ?? read.map((r) => r.block.id));
  const inStory = read.filter((r) => shown.has(r.block.id));
  const free = read.filter((r) => !shown.has(r.block.id));
  return [
    ...inStory.map((r) => r.block),
    ...placeTourBlocks(free, { fail, lenient, onDropped }),
  ];
}

function one(
  kind: TourBlock['kind'],
  patch: Record<string, unknown>,
  options: ReadOptions = {}
): TourBlock | undefined {
  return parse([{ ...VALID[kind], ...patch }], options)[0];
}

/** `n` code points as the rule counts them, written with combining marks
 *  (every other code point a U+0301 on the letter before it). */
function combining(n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) s += i % 2 === 0 ? 'e' : '́';
  return s;
}

/** `n` code points, each a surrogate pair (two UTF-16 units). */
function astral(n: number): string {
  return '\u{1F600}'.repeat(n);
}

describe('tourTextCount', () => {
  it('counts code points after trimming and collapsing whitespace runs to one space', () => {
    // Why: the editor's counter and the reader must agree on what "40"
    // means; whitespace a creator cannot see must not cost characters.
    expect(tourTextCount('  a \t\n  b  ')).toBe(3);
    expect(tourTextCount('é')).toBe(2);
    expect(tourTextCount('\u{1F600}')).toBe(1);
    expect(tourTextCount('')).toBe(0);
    expect(tourTextCount('  　 ')).toBe(0);
  });

  it('counts UTF-16 units as written for the long text body (no trimming)', () => {
    expect(tourTextCount('\u{1F600}', 'utf16')).toBe(2);
    expect(tourTextCount('  a  ', 'utf16')).toBe(5);
  });
});

describe('checkTourBlockText', () => {
  it('accepts a required text from 1 to its cap and refuses blank, over or non-text', () => {
    const rule = TOUR_BLOCK_TEXT_RULES.shortText.caption;
    expect(checkTourBlockText(rule, 'x')).toEqual({ ok: true, value: 'x' });
    expect(checkTourBlockText(rule, '   ')).toMatchObject({ ok: false });
    expect(checkTourBlockText(rule, 3)).toMatchObject({ ok: false });
    expect(checkTourBlockText(rule, 'x'.repeat(41))).toMatchObject({
      ok: false,
    });
  });

  it('keeps the text exactly as written: readers never rewrite it', () => {
    // Why: a reader that trimmed would make a save rewrite the creator's
    // text without a word; only the COUNT ignores the outer whitespace.
    const rule = TOUR_BLOCK_TEXT_RULES.picture.caption;
    expect(checkTourBlockText(rule, '  two  words ')).toEqual({
      ok: true,
      value: '  two  words ',
    });
  });
});

/** Every capped text field, its kind, whether a value over the cap fails
 *  the file (required) or is dropped (optional), and its unit. */
const CAPPED = [
  ['shortText', 'caption', 40, 'fail'],
  ['shortText', 'description', 160, 'drop'],
  ['longText', 'title', 80, 'fail'],
  ['longText', 'body', 32_000, 'fail'],
  ['picture', 'title', 40, 'drop'],
  ['picture', 'caption', 1200, 'drop'],
  ['picture', 'alt', 300, 'drop'],
  ['video', 'title', 40, 'drop'],
  ['video', 'transcript', 32_000, 'drop'],
  ['audio', 'title', 40, 'drop'],
  ['audio', 'transcript', 32_000, 'drop'],
  ['model', 'title', 80, 'drop'],
  ['character', 'name', 80, 'fail'],
  ['character', 'caption', 2000, 'drop'],
] as const;

describe('every cap at N-1, N and N+1', () => {
  for (const [kind, field, cap, over] of CAPPED) {
    const utf16 = kind === 'longText' && field === 'body';
    describe(`${kind}.${field} (${String(cap)}, ${over} over)`, () => {
      // Each text is built to count exactly n in the field's own unit,
      // in three spellings: plain letters, combining marks, astral.
      const spellings: readonly [string, (n: number) => string][] = utf16
        ? [
            ['letters', (n) => 'a'.repeat(n)],
            // n UTF-16 units of surrogate pairs, plus one letter when odd.
            [
              'surrogate pairs',
              (n) => astral(Math.floor(n / 2)) + 'a'.repeat(n % 2),
            ],
            ['combining marks', (n) => combining(n)],
          ]
        : [
            ['letters', (n) => 'a'.repeat(n)],
            ['combining marks', (n) => combining(n)],
            ['surrogate pairs', (n) => astral(n)],
          ];
      for (const [name, text] of spellings) {
        it(`keeps ${String(cap - 1)} and ${String(cap)} ${name}`, () => {
          for (const n of [cap - 1, cap]) {
            const block = one(kind, { [field]: text(n) }) as unknown as Record<
              string,
              unknown
            >;
            expect(block[field]).toBe(text(n));
          }
        });
        if (over === 'fail') {
          it(`refuses ${String(cap + 1)} ${name}`, () => {
            expect(() => one(kind, { [field]: text(cap + 1) })).toThrow(
              Invalid
            );
          });
        } else {
          it(`drops ${String(cap + 1)} ${name}, and says so`, () => {
            const drops: TourBlockDrop[] = [];
            const block = one(kind, { [field]: text(cap + 1) }, { drops });
            expect(block).toBeDefined();
            expect(field in block!).toBe(false);
            expect(drops).toEqual([
              expect.objectContaining({
                kind: 'field',
                block: block!.id,
                field,
              }),
            ]);
          });
        }
      }
    });
  }

  it('counts an over-long raw text by its collapsed form: 40 letters with whitespace runs and padding is a valid caption', () => {
    // Why: the raw string is 60+ code points; the rule counts 40.
    const caption = `  ${'ab \t\n cd'.repeat(8).replace(/ \t\n /g, ' 　 ')}  `;
    expect(tourTextCount(caption)).toBeLessThanOrEqual(40);
    expect([...caption].length).toBeGreaterThan(40);
    expect(one('shortText', { caption })).toMatchObject({ caption });
  });

  it('a long text body counts UTF-16 units as written: 32 000 spaces around one letter is still at the cap', () => {
    const body = `${' '.repeat(15_999)}a${' '.repeat(16_000)}`;
    expect(body.length).toBe(32_000);
    expect(one('longText', { body })).toMatchObject({ body });
    expect(() => one('longText', { body: `${body} ` })).toThrow(Invalid);
    expect(() => one('longText', { body: ' '.repeat(10) })).toThrow(Invalid);
  });

  it('an optional text that is blank is simply absent, and nothing is reported', () => {
    const drops: TourBlockDrop[] = [];
    const block = one('picture', { caption: '  ' }, { drops });
    expect(block !== undefined && 'caption' in block).toBe(false);
    expect(drops).toEqual([]);
  });

  it('an optional text that is not a string is dropped and reported', () => {
    const drops: TourBlockDrop[] = [];
    const block = one('picture', { alt: 42 }, { drops });
    expect(block !== undefined && 'alt' in block).toBe(false);
    expect(drops).toHaveLength(1);
  });

  it('a required text that is missing or blank fails the file', () => {
    expect(() => one('shortText', { caption: undefined })).toThrow(Invalid);
    expect(() => one('character', { name: ' ' })).toThrow(Invalid);
  });

  it.each([
    ['video', 'transcript'],
    ['audio', 'transcript'],
    ['character', 'caption'],
  ] as const)('a %s may have no %s', (kind, field) => {
    // Why: a creator can place a clip, a sound or a figure before writing
    // its text, so a blank one must not fail the write; it stays absent, so
    // a draft and the written file agree.
    for (const value of [undefined, '', '   ']) {
      const drops: TourBlockDrop[] = [];
      const block = one(kind, { [field]: value }, { drops });
      expect(block !== undefined && field in block).toBe(false);
      expect(drops).toEqual([]);
    }
  });
});

describe('a video in the world', () => {
  // Why this test matters: a free video stands as a screen, a cutout or a
  // porthole, each as wide as its `widthM`; when it starts and whether it
  // starts with sound are the creator's, read here so the viewer never
  // meets a start it does not know or a distance out of bounds.
  it.each(['screen', 'cutout', 'porthole', 'window', 'standHere'])(
    'needs its width in the %s view, and keeps it in a card',
    (view) => {
      expect(() => one('video', { view })).toThrow(
        `"blocks[0].widthM" is required for a video in the world (${view})`
      );
      expect(one('video', { view, widthM: 1.5 })).toMatchObject({
        widthM: 1.5,
      });
      expect(one('video', { widthM: 1.5 })).toMatchObject({ widthM: 1.5 });
      expect(() => one('video', { view, widthM: 0.01 })).toThrow(
        /from 0.05 to 50/
      );
    }
  );

  it('reads the start, its distance, the sound, the alpha and the loop', () => {
    const world = { view: 'screen', widthM: 1 };
    for (const start of ['enter', 'near', 'look', 'tap']) {
      expect(one('video', { ...world, start })).toMatchObject({ start });
    }
    expect(one('video', { ...world, start: 'near', withinM: 6 })).toMatchObject(
      { withinM: 6 }
    );
    for (const sound of ['on', 'off']) {
      expect(one('video', { ...world, sound })).toMatchObject({ sound });
    }
    for (const alpha of ['none', 'stacked']) {
      expect(one('video', { ...world, alpha })).toMatchObject({ alpha });
    }
    for (const loop of ['off', 'on']) {
      expect(one('video', { ...world, loop })).toMatchObject({ loop });
    }
    const plain = one('video', world) as unknown as Record<string, unknown>;
    for (const field of ['start', 'withinM', 'sound', 'alpha', 'loop']) {
      expect(field in plain, field).toBe(false);
    }
  });

  it('refuses a start, a sound or an alpha it does not know, and a distance out of bounds', () => {
    const world = { view: 'screen', widthM: 1 };
    expect(() => one('video', { ...world, start: 'wave' })).toThrow(
      '"blocks[0].start" must be one of enter, near, look, tap'
    );
    expect(() => one('video', { ...world, sound: 'loud' })).toThrow(
      '"blocks[0].sound" must be one of on, off'
    );
    expect(() => one('video', { ...world, alpha: 'green' })).toThrow(
      '"blocks[0].alpha" must be one of none, stacked'
    );
    expect(() => one('video', { ...world, loop: true })).toThrow(
      '"blocks[0].loop" must be one of off, on'
    );
    for (const withinM of [0.5, 21]) {
      expect(() => one('video', { ...world, withinM })).toThrow(/from 1 to 20/);
    }
  });

  // Why this test matters: captions are the creator's WebVTT text, kept
  // as written (the viewer reads the cues) and capped like a transcript,
  // so a tour file cannot carry an unbounded text into every visitor's
  // player.
  it('keeps captions as written and leaves them out over their cap', () => {
    const vtt = 'WEBVTT\n\n00:00.000 --> 00:02.000\nHello';
    expect(one('video', { captions: vtt })).toMatchObject({ captions: vtt });
    for (const captions of ['x'.repeat(32_001), 7]) {
      const read = one('video', { captions }) as unknown as object;
      expect('captions' in read).toBe(false);
    }
  });

  // Why this test matters: a later minor may add a start, a sound or a
  // loop. A reader of this minor must still show that newer file's video,
  // without just the word it does not know, and say so - the short text's
  // rule, not a skipped block.
  it.each([
    ['start', 'wave'],
    ['sound', 'loud'],
    ['loop', 'twice'],
  ])('a lenient reader drops only an unknown %s (%s)', (field, value) => {
    const drops: TourBlockDrop[] = [];
    const odd = { ...VALID.video, view: 'screen', widthM: 1, [field]: value };
    const [video] = parse([odd], { lenient: true, drops });
    expect(video).toMatchObject({ kind: 'video', view: 'screen', widthM: 1 });
    expect(field in (video as unknown as object)).toBe(false);
    expect(drops).toEqual([
      expect.objectContaining({ kind: 'field', block: 'b4', field }),
    ]);
  });

  // Why: an alpha names how the clip packs its matte. Shown without it,
  // a newer packing's matte half would stand on screen beside the picture,
  // so a lenient reader skips the whole video (and says so) rather than
  // dropping the field; a strict one refuses the file.
  it('an unknown alpha skips the whole video in a lenient read', () => {
    const drops: TourBlockDrop[] = [];
    const odd = { ...VALID.video, view: 'screen', widthM: 1, alpha: 'side' };
    expect(parse([odd], { lenient: true, shown: [], drops })).toEqual([]);
    expect(drops).toEqual([expect.objectContaining({ kind: 'block' })]);
    expect(() => parse([odd], { lenient: false })).toThrow('"blocks[0].alpha"');
  });

  // Why: a value of the wrong type is no word a later minor can add, so it
  // fails the file at every minor, as a short text's does.
  it.each([
    ['start', 1],
    ['sound', true],
    ['alpha', null],
    ['loop', ['on']],
  ])('a %s of the wrong type fails at every minor', (field, value) => {
    const odd = { ...VALID.video, view: 'screen', widthM: 1, [field]: value };
    for (const lenient of [false, true]) {
      expect(() => parse([odd], { lenient })).toThrow(`"blocks[0].${field}"`);
    }
  });
});

describe('media references and sizes', () => {
  it('every media field names an asset of its own kind', () => {
    // Why: a renderer must never meet a picture that is a sound.
    expect(() => one('picture', { image: 'voice' })).toThrow(/image asset/);
    expect(() => one('picture', { image: 'missing' })).toThrow(Invalid);
    expect(() => one('video', { video: 'gate' })).toThrow(/video asset/);
    expect(() => one('video', { poster: 'clip' })).toThrow(/image asset/);
    expect(one('video', { poster: 'gate' })).toMatchObject({ poster: 'gate' });
    expect(() => one('audio', { audio: 'clip' })).toThrow(/audio asset/);
    expect(() => one('model', { asset: 'gate' })).toThrow(/model asset/);
    expect(() => one('character', { image: 'arch' })).toThrow(/image asset/);
    expect(() => one('character', { voice: 'gate' })).toThrow(/audio asset/);
    expect(one('character', { voice: 'voice' })).toMatchObject({
      voice: 'voice',
    });
  });

  it('a picture is 0.05 to 50 m wide, inclusive', () => {
    for (const widthM of [0.05, 1, 50]) {
      expect(one('picture', { widthM })).toMatchObject({ widthM });
    }
    for (const widthM of [0.049, 50.01, 0, -1, Number.NaN, '1', undefined]) {
      expect(() => one('picture', { widthM })).toThrow(Invalid);
    }
  });

  it('sizeM is required for a placed model and optional in a card; the retired stage is no view', () => {
    // Why: a placed model is drawn at its size in metres. The stage (a
    // model at its file's own size on the station's spot) is gone: a
    // model in a story is placed like any other, so `stage` is no view.
    expect(() => one('model', { sizeM: undefined })).toThrow(/sizeM/);
    expect(() => one('model', { view: 'stage' })).toThrow(/view/);
    const card = one('model', { view: 'card', sizeM: undefined });
    expect(card !== undefined && 'sizeM' in card).toBe(false);
    expect(one('model', { view: 'card' })).toMatchObject({ sizeM: 3 });
    for (const sizeM of [0.05, 500]) {
      expect(one('model', { sizeM })).toMatchObject({ sizeM });
    }
    for (const sizeM of [0.049, 500.1, 0, Number.POSITIVE_INFINITY]) {
      expect(() => one('model', { sizeM })).toThrow(Invalid);
    }
  });

  it('keeps createdAtIso when it is a timestamp and refuses one that is not', () => {
    const at = '2026-10-26T10:00:00.000Z';
    expect(one('shortText', { createdAtIso: at })).toMatchObject({
      createdAtIso: at,
    });
    expect(() => one('shortText', { createdAtIso: 'yesterday' })).toThrow(
      Invalid
    );
  });

  // Why: the drawing cuts an item where this says, on every page. A value a
  // reader lets through wrong hides an item whole, and one it loses leaves an
  // item that was pushed into the ground lying on top of it.
  it('keeps where the ground meets an item that stands in it, and refuses what is no height', () => {
    for (const groundM of [0.2, -0.175, 500, -500]) {
      expect(one('shortText', { groundM })).toMatchObject({ groundM });
    }
    expect(one('shortText', {})).not.toHaveProperty('groundM');
    for (const groundM of [Number.NaN, 501, -501, '0.2', null]) {
      expect(() => one('shortText', { groundM })).toThrow(
        /"\S*groundM" must be/
      );
    }
  });

  it('every block carries a local pose', () => {
    expect(() => one('longText', { pose: undefined })).toThrow(/pose/);
  });
});

describe('ids', () => {
  it('a block id is a short path-safe id, up to 64 characters', () => {
    expect(one('shortText', { id: 'a'.repeat(64) })).toMatchObject({
      id: 'a'.repeat(64),
    });
    expect(() => one('shortText', { id: 'a'.repeat(65) })).toThrow(Invalid);
    expect(() => one('shortText', { id: 'a b' })).toThrow(Invalid);
  });

  it('a block id may equal an asset id (separate namespaces), but two blocks may not share one', () => {
    // Why: every reference is typed (a picture names an asset, a show
    // step a block), so a shared string is never ambiguous.
    expect(one('picture', { id: 'gate', image: 'gate' })).toMatchObject({
      id: 'gate',
      image: 'gate',
    });
    expect(() =>
      parse([VALID.shortText, { ...VALID.picture, id: 'b1' }])
    ).toThrow(/duplicate block id "b1"/);
  });
});

describe('views', () => {
  it('lists the views this reader draws, per kind', () => {
    expect(TOUR_BLOCK_VIEWS).toEqual({
      shortText: ['pin', 'sign', 'edgeHint', 'ground', 'card'],
      longText: ['lectern', 'reading', 'card'],
      picture: [
        'plane',
        'framed',
        'cutout',
        'thenNow',
        'sharpen',
        'finder',
        'window',
        'viewer',
        'card',
      ],
      video: ['screen', 'cutout', 'porthole', 'window', 'standHere', 'card'],
      audio: ['spot', 'zone', 'card'],
      model: ['placed', 'ghost', 'hotspots', 'cutaway', 'toy', 'card'],
      character: [
        'bubble',
        'speak',
        'two-stations',
        'portrait',
        'popup',
        'card',
      ],
    });
  });

  it("refuses a view the kind does not have, at this reader's own minor", () => {
    expect(() => one('shortText', { view: 'plane' })).toThrow(/view/);
    expect(() => one('longText', { view: 'plane' })).toThrow(/view/);
  });

  it("refuses a block of an unknown kind at this reader's own minor", () => {
    expect(() => parse([{ ...VALID.shortText, kind: 'primitives' }])).toThrow(
      /kind/
    );
  });

  it('a free block stands in a view its kind has for standing free', () => {
    // Why: a text, a picture or a model has a look in the world, so a card
    // would be a block nobody can reach, and a character in his card
    // view shows only while a story runs. A video stands as a screen, a
    // cutout or a porthole; a sound stands as a circle or a zone.
    for (const kind of ['shortText', 'picture', 'model'] as const) {
      expect(parse([VALID[kind]], { shown: [] })).toHaveLength(1);
    }
    expect(() => parse([VALID.video], { shown: [] })).toThrow(
      /stands free in its station/
    );
    for (const view of [
      'screen',
      'cutout',
      'porthole',
      'window',
      'standHere',
    ]) {
      const video = { ...VALID.video, view, widthM: 1.2 };
      expect(parse([video], { shown: [] })[0]?.view).toBe(view);
    }
    expect(() => parse([VALID.audio], { shown: [] })).toThrow(
      /stands free in its station/
    );
    for (const view of ['spot', 'zone']) {
      const sound = { ...VALID.audio, view, radiusM: 6, maxM: 20, volume: 1 };
      expect(parse([sound], { shown: [] })[0]?.view).toBe(view);
    }
    expect(() => parse([VALID.longText], { shown: [] })).toThrow(
      /stands free in its station/
    );
    expect(() =>
      parse([{ ...VALID.character, view: 'card' }], { shown: [] })
    ).toThrow(/stands free in its station/);
    expect(() =>
      parse([{ ...VALID.shortText, view: 'card' }], { shown: [] })
    ).toThrow(/stands free in its station/);
  });

  it.each(TOUR_CHARACTER_VIEWS)(
    'a free character stands in his %s view',
    (view) => {
      // Why: every kind works in a story and directly in a station, so his
      // five views are not story-only.
      expect(
        parse([{ ...VALID.character, view }], { shown: [] })[0]?.view
      ).toBe(view);
    }
  );

  it('the floor view: every kind has one, a view it may stand free in', () => {
    // Why: a newer file's free block in a view this reader does not know
    // keeps standing in its station rather than being dropped.
    expect(tourFloorView('shortText')).toBe('pin');
    expect(tourFloorView('picture')).toBe('plane');
    expect(tourFloorView('model')).toBe('placed');
    expect(tourFloorView('longText')).toBe('reading');
    expect(tourFloorView('video')).toBe('screen');
    expect(tourFloorView('audio')).toBe('spot');
    expect(tourFloorView('character')).toBe('speak');
    for (const kind of Object.keys(
      TOUR_FREE_BLOCK_VIEWS
    ) as TourBlock['kind'][]) {
      const views: readonly string[] = TOUR_FREE_BLOCK_VIEWS[kind];
      expect(views).toContain(tourFloorView(kind));
    }
  });
});

describe('a file of a newer minor (lenient)', () => {
  it('a story block in an unknown view falls back to card', () => {
    const drops: TourBlockDrop[] = [];
    const [block] = parse([{ ...VALID.shortText, view: 'billboard' }], {
      lenient: true,
      drops,
    });
    expect(block).toMatchObject({ id: 'b1', view: 'card' });
  });

  it("a free block in an unknown view falls back to its kind's world view", () => {
    const [pin] = parse([{ ...VALID.shortText, view: 'billboard' }], {
      lenient: true,
      shown: [],
    });
    expect(pin).toMatchObject({ view: 'pin' });
    const [placed] = parse([{ ...VALID.model, view: 'pedestal' }], {
      lenient: true,
      shown: [],
    });
    expect(placed).toMatchObject({ view: 'placed', sizeM: 3 });
  });

  it('a free long text in an unknown view stands as its reading sign', () => {
    // Why: the reading sign is a long text's floor, so it is shown.
    const drops: TourBlockDrop[] = [];
    const blocks = parse([{ ...VALID.longText, view: 'captions' }], {
      lenient: true,
      shown: [],
      drops,
    });
    expect(blocks).toEqual([
      expect.objectContaining({ id: 'b2', view: 'reading' }),
    ]);
    expect(drops).toEqual([]);
  });

  it('a free model in an unknown view without a size is skipped (no size to place it at)', () => {
    const drops: TourBlockDrop[] = [];
    const blocks = parse(
      [{ ...VALID.model, view: 'pedestal', sizeM: undefined }],
      { lenient: true, shown: [], drops }
    );
    expect(blocks).toEqual([]);
    expect(drops).toHaveLength(1);
  });

  it('a block of an unknown kind, or naming an asset this reader does not have, is skipped and reported', () => {
    const drops: TourBlockDrop[] = [];
    const blocks = parse(
      [
        { ...VALID.shortText, id: 'x1', kind: 'primitives' },
        { ...VALID.picture, id: 'x2', image: 'splat' },
        VALID.shortText,
      ],
      { lenient: true, drops }
    );
    expect(blocks.map((b) => b.id)).toEqual(['b1']);
    expect(drops.map((d) => d.block)).toEqual(['x1', 'x2']);
  });

  it('a required text over its cap skips the block; an optional one is left out silently', () => {
    // Why: a newer minor may widen a cap; this reader cannot show what it
    // would have to cut, and the drop of an optional value is that
    // minor's business (the tour details' rule).
    const drops: TourBlockDrop[] = [];
    const blocks = parse(
      [
        { ...VALID.shortText, id: 'x1', caption: 'a'.repeat(41) },
        { ...VALID.shortText, description: 'a'.repeat(161) },
      ],
      { lenient: true, drops }
    );
    expect(blocks).toEqual([
      expect.not.objectContaining({ description: expect.anything() }),
    ]);
    expect(blocks.map((b) => b.id)).toEqual(['b1']);
    expect(drops.map((d) => [d.kind, d.block])).toEqual([['block', 'x1']]);
  });

  it("never throws on a newer minor's shapes inside a block list", () => {
    const odd = [
      { ...VALID.video, view: 'porthole', start: { trigger: 'look' } },
      { ...VALID.picture, view: 'thenNow', viewpoint: { hfovDeg: 60 } },
      { ...VALID.audio, mode: 'soundscape' },
      { kind: 'primitives', id: 'p', pose, parts: [] },
    ];
    expect(() => parse(odd, { lenient: true })).not.toThrow();
  });
});

describe('the exact words a tour author reads, and shapes coerced into valid ones', () => {
  // Why this test matters: the messages name the field path and the rule
  // broken, which is all a hand-editing author has to go on; the tests
  // above match only a fragment, so a message that lost its path, its
  // unit or its article still passed. And a number or an array where a
  // string belongs can coerce into a valid id, kind or timestamp
  // (`String(['shortText'])`, `Date.parse(123)`, a regex test on 123),
  // which the reader must refuse rather than accept by accident.
  it('says which field broke which rule, in words', () => {
    expect(() => one('shortText', { caption: 'x'.repeat(41) })).toThrow(
      '"blocks[0].caption" is longer than 40 characters'
    );
    expect(
      checkTourBlockText(
        TOUR_BLOCK_TEXT_RULES.longText.body,
        'x'.repeat(32_001)
      )
    ).toEqual({ ok: false, reason: 'is longer than 32000 UTF-16 units' });
    expect(() => one('picture', { image: 'voice' })).toThrow(
      '"blocks[0].image" must name an image asset'
    );
    expect(() => one('audio', { audio: 'clip' })).toThrow(
      '"blocks[0].audio" must name an audio asset'
    );
    expect(() => one('video', { video: 'gate' })).toThrow(
      '"blocks[0].video" must name a video asset'
    );
    expect(() => one('model', { asset: 'gate' })).toThrow(
      '"blocks[0].asset" must name a model asset'
    );
    expect(() => one('picture', { widthM: 60 })).toThrow(
      '"blocks[0].widthM" must be a number of metres from 0.05 to 50'
    );
    expect(() => one('shortText', { view: 'plane' })).toThrow(
      '"blocks[0].view" must be pin, sign, edgeHint, ground, card for a shortText'
    );
    expect(() => one('shortText', { createdAtIso: 'yesterday' })).toThrow(
      '"blocks[0].createdAtIso" must be an ISO-8601 timestamp'
    );
    expect(() => one('shortText', { id: 'a b' })).toThrow(
      '"blocks[0].id" must be a short path-safe id'
    );
    expect(() => parse([VALID.shortText, 42])).toThrow(
      '"blocks[1]" must be an object'
    );
    expect(() => parse([null])).toThrow('"blocks[0]" must be an object');
  });

  it('refuses a number or an array that would coerce into a valid id, kind or timestamp', () => {
    expect(() => one('shortText', { id: 123 })).toThrow(Invalid);
    expect(() => one('shortText', { kind: ['shortText'] })).toThrow(Invalid);
    expect(() => one('shortText', { createdAtIso: 123 })).toThrow(Invalid);
  });

  it('a size that is not positive is malformed even for a newer minor; one out of range only skips the block', () => {
    for (const widthM of [0, -1]) {
      expect(() => one('picture', { widthM }, { lenient: true })).toThrow(
        Invalid
      );
    }
    expect(one('picture', { widthM: 60 }, { lenient: true })).toBeUndefined();
  });

  it('an optional text over its cap is left out without a listener too', () => {
    const read = readTourBlocks(
      [{ ...VALID.shortText, description: 'x'.repeat(10_000) }],
      'blocks',
      { assets: ASSETS, fail }
    );
    expect(read.map((r) => r.block)).toEqual([
      expect.not.objectContaining({ description: expect.anything() }),
    ]);
  });
});

/** A note at the arch's keystone, facing out of it. */
const NOTE = { position: [0, 2.5, 0.4], normal: [0, 0, 1], title: 'Keystone' };
const SECTION = {
  name: 'Through the arch',
  position: [0, 0, 0],
  normal: [0, 0, 1],
};

function model(
  patch: Record<string, unknown>,
  options: ReadOptions = {}
): TourModelBlock | undefined {
  return one('model', patch, options) as TourModelBlock | undefined;
}

describe("a model's views, notes, sections and clip", () => {
  it('every world view of a model stands free, and needs a size like placed', () => {
    // Why: each of these views draws the model at its pose and size in
    // the world; one without a size would have nothing to scale by.
    expect(TOUR_MODEL_WORLD_VIEWS).toEqual([
      'placed',
      'ghost',
      'hotspots',
      'cutaway',
      'toy',
    ]);
    for (const view of TOUR_MODEL_WORLD_VIEWS) {
      expect(TOUR_WORLD_VIEWS.has(view)).toBe(true);
      expect(parse([{ ...VALID.model, view }], { shown: [] })).toEqual([
        expect.objectContaining({ view, sizeM: 3 }),
      ]);
      expect(() => model({ view, sizeM: undefined })).toThrow(
        `"blocks[0].sizeM" is required for a model in the world (${view})`
      );
    }
    expect([...TOUR_WORLD_VIEWS]).toEqual([
      'pin',
      'sign',
      'edgeHint',
      'ground',
      'lectern',
      'reading',
      'plane',
      'framed',
      'cutout',
      'thenNow',
      'sharpen',
      'finder',
      'window',
      'viewer',
      'screen',
      'porthole',
      'standHere',
      'spot',
      'zone',
      ...TOUR_MODEL_WORLD_VIEWS,
    ]);
  });

  it('keeps notes, sections and a clip exactly as written', () => {
    const second = {
      ...NOTE,
      title: 'Foot',
      text: 'Worn by a thousand carts.',
    };
    const read = model({
      view: 'hotspots',
      animation: { name: 'Swing', autoplay: true },
      annotations: [NOTE, second],
      sections: [SECTION],
    });
    expect(read).toMatchObject({
      animation: { name: 'Swing', autoplay: true },
      annotations: [NOTE, second],
      sections: [SECTION],
    });
  });

  it('notes are read from the block, so a model block naming another file carries the same notes', () => {
    // Why: notes are written on the block, not in the model file, so a
    // block that names another asset reads the same notes; that is what
    // lets a creator swap a better scan in without losing them.
    const before = model({ view: 'hotspots', annotations: [NOTE] });
    const assets = parseTourAssets(
      [
        { id: 'arch', path: 'content/arch.glb' },
        { id: 'arch2', path: 'content/arch2.glb' },
      ],
      { fail }
    );
    const read = readTourBlocks(
      [
        {
          ...VALID.model,
          view: 'hotspots',
          asset: 'arch2',
          annotations: [NOTE],
        },
      ],
      'blocks',
      { assets, fail }
    );
    const after = read[0]?.block as TourModelBlock | undefined;
    expect(after?.asset).toBe('arch2');
    expect(after?.annotations).toEqual(before?.annotations);
  });

  it('an empty note list reads as no notes, and an empty section list as no sections', () => {
    // Why: an absent section list is a working
    // cutaway - one cut that turns to face the visitor - so an empty one
    // reads the same, as an empty note list reads as no notes, rather than
    // refusing the whole tour.
    expect(model({ annotations: [] })).not.toHaveProperty('annotations');
    expect(model({ view: 'cutaway', sections: [] })).not.toHaveProperty(
      'sections'
    );
    expect(model({ view: 'cutaway' })).not.toHaveProperty('sections');
  });

  it('holds at most 32 notes and 4 sections; more fails here and skips for a newer minor', () => {
    const notes = (n: number) => Array.from({ length: n }, () => NOTE);
    const sections = (n: number) => Array.from({ length: n }, () => SECTION);
    expect(TOUR_MODEL_MAX_NOTES).toBe(32);
    expect(TOUR_MODEL_MAX_SECTIONS).toBe(4);
    expect(model({ annotations: notes(32) })?.annotations).toHaveLength(32);
    expect(() => model({ annotations: notes(33) })).toThrow(/at most 32/);
    expect(
      model({ annotations: notes(33) }, { lenient: true })
    ).toBeUndefined();
    for (const n of [1, 4]) {
      expect(
        model({ view: 'cutaway', sections: sections(n) })?.sections
      ).toHaveLength(n);
    }
    expect(() => model({ sections: sections(5) })).toThrow(/at most 4/);
    expect(model({ sections: sections(5) }, { lenient: true })).toBeUndefined();
  });

  it("a note's title is required and capped at 64; its text is optional and capped at 1024", () => {
    expect(
      model({ annotations: [{ ...NOTE, title: 'x'.repeat(64) }] })
    ).toBeDefined();
    expect(() =>
      model({ annotations: [{ ...NOTE, title: 'x'.repeat(65) }] })
    ).toThrow(/annotations\[0\]\.title" is longer than 64/);
    expect(() => model({ annotations: [{ ...NOTE, title: ' ' }] })).toThrow(
      /title" is empty/
    );
    const drops: TourBlockDrop[] = [];
    const read = model(
      { annotations: [{ ...NOTE, text: 'y'.repeat(1025) }] },
      { drops }
    );
    expect(read?.annotations?.[0]).not.toHaveProperty('text');
    expect(drops).toEqual([
      expect.objectContaining({ kind: 'field', block: 'b6', field: 'text' }),
    ]);
    const full = model({ annotations: [{ ...NOTE, text: 'y'.repeat(1024) }] });
    expect(full?.annotations?.[0]?.text).toHaveLength(1024);
  });

  it('a point or direction must be three finite numbers: malformed at every minor', () => {
    // Why: no revision can make a point of two numbers or a NaN
    // meaningful, so even a newer minor's file fails on them.
    const bad: unknown[] = [
      [0, 0],
      [0, 0, 0, 0],
      [0, Number.NaN, 0],
      [0, '1', 0],
      'up',
      null,
    ];
    for (const value of bad) {
      for (const lenient of [false, true]) {
        expect(() =>
          model({ annotations: [{ ...NOTE, position: value }] }, { lenient })
        ).toThrow(Invalid);
        expect(() =>
          model({ sections: [{ ...SECTION, normal: value }] }, { lenient })
        ).toThrow(Invalid);
      }
    }
    expect(
      model({ annotations: [{ ...NOTE, position: [0, 0, 0] }] })
    ).toBeDefined();
  });

  it('a zero or near-zero direction fails a file of this minor, and costs a newer one only its note or section', () => {
    // Why: a direction shorter than the floor (1e-9, a policy, not a
    // limit of the arithmetic: such a vector still normalises) carries no
    // direction anyone meant - a zero written with rounding noise. A file
    // of this reader's own minor is refused for it. A newer minor's file
    // must not lose its whole model over one bad note: only that note or
    // section is left out, and the reader hears which.
    for (const normal of [
      [0, 0, 0],
      [1e-12, 0, -1e-12],
    ]) {
      expect(() => model({ annotations: [{ ...NOTE, normal }] })).toThrow(
        /must not be zero/
      );
      expect(() => model({ sections: [{ ...SECTION, normal }] })).toThrow(
        /must not be zero/
      );
    }
    const drops: TourBlockDrop[] = [];
    const read = model(
      {
        annotations: [
          { ...NOTE, normal: [0, 0, 0] },
          { ...NOTE, title: 'Kept' },
        ],
        sections: [{ ...SECTION, normal: [1e-12, 0, -1e-12] }],
      },
      { lenient: true, drops }
    );
    expect(read?.annotations?.map((n) => n.title)).toEqual(['Kept']);
    expect(read?.sections).toBeUndefined();
    expect(drops).toEqual([
      expect.objectContaining({
        kind: 'field',
        field: 'annotations[0]',
        reason: expect.stringMatching(/must not be zero/),
      }),
      expect.objectContaining({
        kind: 'field',
        field: 'sections[0]',
        reason: expect.stringMatching(/must not be zero/),
      }),
    ]);
    // Just at the floor, a direction is kept.
    expect(
      model({ annotations: [{ ...NOTE, normal: [1e-9, 0, 0] }] })?.annotations
    ).toHaveLength(1);
  });

  it("a point beyond 10 000 of the model's origin fails here and skips for a newer minor", () => {
    const edge = TOUR_MODEL_SPACE_MAX;
    expect(
      model({ annotations: [{ ...NOTE, position: [edge, -edge, 0] }] })
    ).toBeDefined();
    expect(() =>
      model({ annotations: [{ ...NOTE, position: [edge + 1, 0, 0] }] })
    ).toThrow(/within 10000/);
    expect(
      model(
        { sections: [{ ...SECTION, position: [0, 0, -edge - 1] }] },
        { lenient: true }
      )
    ).toBeUndefined();
  });

  it('a clip needs a name and a yes or no for autoplay', () => {
    expect(() => model({ animation: { autoplay: true } })).toThrow(
      /animation\.name" must be text/
    );
    expect(() =>
      model({ animation: { name: 'Swing', autoplay: 'yes' } })
    ).toThrow(/autoplay" must be true or false/);
    expect(() => model({ animation: 'Swing' })).toThrow(
      /animation" must be an object/
    );
    expect(
      model({ animation: { name: 'Swing', autoplay: false } })?.animation
    ).toEqual({ name: 'Swing', autoplay: false });
  });

  it('a section needs a name of at most 40', () => {
    expect(
      model({ sections: [{ ...SECTION, name: 'z'.repeat(40) }] })
    ).toBeDefined();
    expect(() =>
      model({ sections: [{ ...SECTION, name: 'z'.repeat(41) }] })
    ).toThrow(/sections\[0\]\.name" is longer than 40/);
    expect(() =>
      model({ sections: [{ ...SECTION, name: undefined }] })
    ).toThrow(/name" must be text/);
  });

  it('notes and sections that are not lists of objects are malformed at every minor', () => {
    expect(() => model({ annotations: NOTE }, { lenient: true })).toThrow(
      /annotations" must be an array/
    );
    expect(() =>
      model({ annotations: ['Keystone'] }, { lenient: true })
    ).toThrow(/annotations\[0\]" must be an object/);
    expect(() => model({ sections: [7] }, { lenient: true })).toThrow(
      /sections\[0\]" must be an object/
    );
  });
});
