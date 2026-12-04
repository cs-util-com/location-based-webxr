/**
 * Why this test matters: the rebuild is what turns "the creator measured
 * the code" into a hosted zip a visitor can open. It must add or replace
 * exactly the named entries, keep every other entry byte-identical (a
 * recorder zip's photos and action stream ride through it), keep STORE
 * mode (the range reader depends on it), accept whatever entry names the
 * hosted archive already had (M1 review #2), and THROW on failure rather
 * than hand back the input - a creator who uploads the old zip believing
 * it is the new one has lost the measuring session with no error anywhere.
 */

import {
  BlobReader,
  BlobWriter,
  ERR_OVERLAPPING_ENTRY,
  TextReader,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from '@zip.js/zip.js';
import { describe, expect, it, vi } from 'vitest';

import { ArchiveLimitError } from './archive-limits';
import { DecompressionBudget } from './capped-zip-entries';
import { packFilesAsZip, ZipPackagingError } from './pack-files-as-zip';
import { readStoredCentralDirectory } from '../test-utils/zip-central-directory';
import { rebuildZipWithEntries } from './zip-rebuild';

async function entryBytes(zip: Blob): Promise<Map<string, Uint8Array>> {
  const reader = new ZipReader(new BlobReader(zip));
  try {
    const out = new Map<string, Uint8Array>();
    for (const entry of await reader.getEntries()) {
      if (entry.directory) continue;
      out.set(entry.filename, await entry.getData(new Uint8ArrayWriter()));
    }
    return out;
  } finally {
    await reader.close();
  }
}

const PHOTO = new Uint8Array(512).map((_, i) => (i * 7) % 256);
/** Larger than zip.js's 512 KiB chunk, so the carried-entry path is proven
 *  across chunk boundaries (M1 review #11). */
const BIG = new Uint8Array(1_200_000).map((_, i) => (i * 31 + 7) % 256);

async function recordingLikeZip(): Promise<Blob> {
  return packFilesAsZip([
    { path: 'session.json', data: '{"odomCoordVersion":2}' },
    { path: 'actions/000001.json', data: '[{"type":"x"}]' },
    { path: 'images/frame_000001.jpg', data: PHOTO },
  ]);
}

describe('rebuildZipWithEntries', () => {
  it('adds new entries and keeps every existing entry byte-identical', async () => {
    const input = await recordingLikeZip();
    const out = await rebuildZipWithEntries(input, [
      { path: 'qr/abc123.json', data: '{"version":1}' },
      { path: 'tour.json', data: '{"version":1,"objects":[]}' },
    ]);
    const before = await entryBytes(input);
    const after = await entryBytes(out);
    expect([...after.keys()].sort()).toEqual([
      'actions/000001.json',
      'images/frame_000001.jpg',
      'qr/abc123.json',
      'session.json',
      'tour.json',
    ]);
    for (const [name, bytes] of before) {
      expect(after.get(name)).toEqual(bytes);
    }
    expect(new TextDecoder().decode(after.get('tour.json'))).toBe(
      '{"version":1,"objects":[]}'
    );
  });

  it('carries a multi-chunk entry byte-identical (Blob-backed, off the JS heap)', async () => {
    const input = await packFilesAsZip([{ path: 'images/big.jpg', data: BIG }]);
    const out = await rebuildZipWithEntries(input, [
      { path: 'tour.json', data: '{}' },
    ]);
    // Buffer.equals, not toEqual: a deep equality over 1.2 million elements
    // costs seconds; the length check keeps a failure readable.
    const big = (await entryBytes(out)).get('images/big.jpg');
    expect(big?.length).toBe(BIG.length);
    expect(Buffer.from(big!).equals(Buffer.from(BIG))).toBe(true);
  });

  it('replaces an entry that already exists at the same path, once', async () => {
    const input = await packFilesAsZip([
      { path: 'tour.json', data: '{"version":1,"objects":[]}' },
      { path: 'content/a.jpg', data: PHOTO },
    ]);
    const out = await rebuildZipWithEntries(input, [
      { path: 'tour.json', data: '{"version":1,"objects":[{"id":"a"}]}' },
    ]);
    const after = await entryBytes(out);
    expect([...after.keys()].sort()).toEqual(['content/a.jpg', 'tour.json']);
    expect(new TextDecoder().decode(after.get('tour.json'))).toContain(
      '"id":"a"'
    );
    const central = readStoredCentralDirectory(
      new Uint8Array(await out.arrayBuffer())
    );
    expect(central.filter((e) => e.name === 'tour.json')).toHaveLength(1);
  });

  it('keeps STORE mode for carried-over and new entries alike', async () => {
    const out = await rebuildZipWithEntries(await recordingLikeZip(), [
      { path: 'tour.json', data: '{}' },
    ]);
    const central = readStoredCentralDirectory(
      new Uint8Array(await out.arrayBuffer())
    );
    expect(central).toHaveLength(4);
    for (const entry of central) expect(entry.stored).toBe(true);
  });

  it('accepts a zero-entry input archive (the starter zip after a fresh pack)', async () => {
    const out = await rebuildZipWithEntries(await packFilesAsZip([]), [
      { path: 'tour.json', data: '{}' },
    ]);
    expect([...(await entryBytes(out)).keys()]).toEqual(['tour.json']);
  });

  it('re-emits an archive whose existing names would fail the author-path rules, collapsing a duplicate name to its last occurrence (M1 review #2)', async () => {
    // Hand-built: a `./`-prefixed name and the same name twice - legal ZIP,
    // produced by real tools, and not the creator's fault.
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('./odd.txt', new TextReader('odd'));
    await writer.add('twice.txt', new TextReader('first'));
    // zip.js refuses a duplicate name; the rebuild must cope with one from
    // another tool, so the second add is attempted and its refusal ignored.
    await writer
      .add('twice.txt', new TextReader('second'))
      .catch(() => undefined);
    const input = await writer.close();
    const out = await rebuildZipWithEntries(input, [
      { path: 'tour.json', data: '{}' },
    ]);
    const after = await entryBytes(out);
    expect(after.has('./odd.txt')).toBe(true);
    expect(after.has('tour.json')).toBe(true);
    const twice = after.get('twice.txt');
    expect(twice).toBeDefined();
    // Whichever copies zip.js let through, exactly ONE survives.
    const central = readStoredCentralDirectory(
      new Uint8Array(await out.arrayBuffer())
    );
    expect(central.filter((e) => e.name === 'twice.txt')).toHaveLength(1);
  });

  it('REPLACES an archive-derived name the author rules would refuse (PR #438 review)', async () => {
    // The rule this module already states - "an archive that opened is
    // re-emitted as it is, whatever its entry names" - was applied to
    // CARRIED entries only. A caller that replaces an existing entry has to
    // name it, and the name it must use is the archive's own; that name
    // then went through the NEW-entry validation and was refused.
    //
    // The live case: the coverage backfill finds session.json by suffix, so
    // it deliberately tolerates an entry named `./session.json` - and then
    // could not write it back, because a leading `.` segment is exactly
    // what the new-path rules reject. The recording was silently skipped
    // with a log line.
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('./session.json', new TextReader('{"a":1}'));
    await writer.add('keep.txt', new TextReader('keep'));
    const input = await writer.close();

    const out = await rebuildZipWithEntries(input, [
      { path: './session.json', data: '{"a":2}' },
    ]);
    const after = await entryBytes(out);
    // Replaced in place, at the name the archive used - not moved.
    expect(new TextDecoder().decode(after.get('./session.json'))).toBe(
      '{"a":2}'
    );
    expect(after.has('keep.txt')).toBe(true);
  });

  it("ADDS a new entry under the archive's own ./ convention (the finish's photos)", async () => {
    // Why this test matters: replacing an entry by the name the archive
    // already carries was the first half of this fix. This is the other,
    // and it is the one that dead-ends a creator. The Tour Viewer's finish
    // builds each captured photo's path from the prefix it found the
    // manifest at, so in a `./`-written zip it invents
    // `./content/<id>.jpg` - a path no archive entry carries yet, refused
    // for its `.` segment, throwing at the exact moment the creator has
    // finished walking their tour. A new path that follows the archive's
    // own convention is not a traversal attempt.
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('./tour.json', new TextReader('{"version":1}'));
    await writer.add('./content/old.jpg', new TextReader('old'));
    const input = await writer.close();

    const out = await rebuildZipWithEntries(input, [
      { path: './tour.json', data: '{"version":2}' },
      { path: './content/new.jpg', data: PHOTO },
      { path: './qr/abc123.json', data: '{"version":1}' },
    ]);
    const after = await entryBytes(out);
    expect([...after.keys()].sort()).toEqual([
      './content/new.jpg',
      './content/old.jpg',
      './qr/abc123.json',
      './tour.json',
    ]);
    expect(new TextDecoder().decode(after.get('./tour.json'))).toBe(
      '{"version":2}'
    );
    expect(after.get('./content/new.jpg')).toEqual(PHOTO);
  });

  it('REPLACES a ./ entry when the caller names it without the prefix', async () => {
    // Why this test matters: the tolerance was applied to the duplicate
    // check but not to the archive lookup, so a caller naming the file the
    // other way round got BOTH entries written - `./session.json` carried
    // through untouched and `session.json` added beside it. Every reader,
    // including this package's own suffix-based finders, treats those as
    // one file, so the archive would silently carry two versions of it and
    // which one wins is the extractor's choice.
    //
    // The rule is that the archive's convention decides: a file the archive
    // already holds is replaced IN PLACE, at the archive's own name,
    // whichever way the caller spells it.
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('./session.json', new TextReader('{"a":1}'));
    await writer.add('./keep.txt', new TextReader('keep'));
    const input = await writer.close();

    const out = await rebuildZipWithEntries(input, [
      { path: 'session.json', data: '{"a":2}' },
    ]);
    const after = await entryBytes(out);
    expect([...after.keys()].sort()).toEqual(['./keep.txt', './session.json']);
    expect(new TextDecoder().decode(after.get('./session.json'))).toBe(
      '{"a":2}'
    );
  });

  it("puts a genuinely NEW entry under the archive's prefix too, not beside it", async () => {
    // Why this test matters: applying the convention only to files the
    // archive already holds leaves a flat name sitting in an archive whose
    // every other entry carries `./` - the mixed archive this module's own
    // suffix-based finders exist to cope with, created by the very code
    // that was meant to stop producing one. The rule is either applied to
    // every path or it is not a rule (PR #440 review).
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('./tour.json', new TextReader('{}'));
    const input = await writer.close();

    const out = await rebuildZipWithEntries(input, [
      { path: 'content/a.jpg', data: PHOTO },
    ]);
    expect([...(await entryBytes(out)).keys()].sort()).toEqual([
      './content/a.jpg',
      './tour.json',
    ]);
  });

  it('does NOT extend that tolerance to a FLAT archive', async () => {
    // Why: the tolerance is for following the archive's convention, not a
    // hole in the path rules. A zip whose entries are flat gives a caller
    // no reason to write `./anything`, and the `.` segment is refused
    // exactly as before.
    const input = await packFilesAsZip([{ path: 'tour.json', data: '{}' }]);
    await expect(
      rebuildZipWithEntries(input, [{ path: './content/a.jpg', data: PHOTO }])
    ).rejects.toThrow(ZipPackagingError);
  });

  it("keeps the caller's prefix on a new name in a MIXED archive", async () => {
    // Why this test matters: it is the regression the narrowing introduced.
    // Restricting the relocation to a uniformly `./` archive was right, and
    // the fallback then wrote the NORMALISED key rather than the path the
    // caller gave - silently stripping a prefix the caller had supplied.
    //
    // That is live, not theoretical. The Tour Viewer builds each captured
    // photo's path from the prefix it found the manifest at, so in an
    // archive holding `./tour.json` it asks for `./content/<id>.jpg`; the
    // reader then looks content up by EXACT name. Dropping it a level would
    // hide every photo of that session from the tour that contains them.
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('./tour.json', new TextReader('{}'));
    await writer.add('session.json', new TextReader('{}')); // mixed
    const input = await writer.close();

    const out = await rebuildZipWithEntries(input, [
      { path: './content/a.jpg', data: PHOTO },
    ]);
    const after = await entryBytes(out);
    expect(after.has('./content/a.jpg')).toBe(true);
    expect(after.has('content/a.jpg')).toBe(false);
  });

  it('refuses ./x and x together, which are one file to every reader', async () => {
    // Why this test matters: the two are different STRINGS, so a duplicate
    // check on the raw path lets both through - and the output then carries
    // two entries that every extractor, and this package's own suffix-based
    // finders, treat as one file. The check compares the normalised form.
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('./session.json', new TextReader('{"a":1}'));
    const input = await writer.close();

    await expect(
      rebuildZipWithEntries(input, [
        { path: './session.json', data: '{"a":2}' },
        { path: 'session.json', data: '{"a":3}' },
      ])
    ).rejects.toThrow(/duplicate entry path/);
  });

  it('still THROWS on an unsafe name the archive does NOT already carry', async () => {
    // The other half, and the reason the validation exists: re-emitting a
    // name the input already had is no new hazard, but INVENTING one is.
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('keep.txt', new TextReader('keep'));
    const input = await writer.close();
    await expect(
      rebuildZipWithEntries(input, [{ path: '../escape.json', data: '{}' }])
    ).rejects.toThrow(/unsafe zip entry path/);
  });
  it('still refuses a duplicate or an unwritable payload among archive-derived names', async () => {
    // The relaxation is about the SHAPE of a name and nothing else. Both
    // of these were briefly let through when the filter that skips the
    // path rules skipped the other two checks with them.
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 0,
    });
    await writer.add('./session.json', new TextReader('{}'));
    const input = await writer.close();
    await expect(
      rebuildZipWithEntries(input, [
        { path: './session.json', data: '{}' },
        { path: './session.json', data: '{}' },
      ])
    ).rejects.toThrow(/duplicate entry path/);
    await expect(
      rebuildZipWithEntries(input, [
        { path: './session.json', data: undefined as unknown as string },
      ])
    ).rejects.toThrow(/no writable data/);
  });
  it('reports progress as entries READ over the count the output will have (a replacement is not counted twice)', async () => {
    const seen: [number, number][] = [];
    await rebuildZipWithEntries(
      await recordingLikeZip(),
      [
        { path: 'session.json', data: '{"replaced":true}' },
        { path: 'tour.json', data: '{}' },
      ],
      { onProgress: (done, total) => seen.push([done, total]) }
    );
    // 3 existing - 1 replaced + 2 new = 4 in the output.
    expect(seen).toEqual([
      [1, 4],
      [2, 4],
      [4, 4],
    ]);
  });

  describe('the removal list (Tour Viewer authoring plan 2026-09-28-0953, M4)', () => {
    // Why these tests matter: a creator who deletes a placed photo expects
    // its bytes to leave the published zip with its record. Without a
    // removal list the rebuild could only add or replace, so every deleted
    // photo left an orphaned `content/<id>.jpg` behind - in a zip the
    // creator uploads over the hosted one, where nothing would ever
    // collect it.
    it('drops the named entries and keeps every other entry byte-identical', async () => {
      const input = await recordingLikeZip();
      const out = await rebuildZipWithEntries(
        input,
        [{ path: 'tour.json', data: '{}' }],
        { remove: ['images/frame_000001.jpg'] }
      );
      const before = await entryBytes(input);
      const after = await entryBytes(out);
      expect([...after.keys()].sort()).toEqual([
        'actions/000001.json',
        'session.json',
        'tour.json',
      ]);
      expect(after.get('session.json')).toEqual(before.get('session.json'));
    });

    it("matches a removal under the archive's own ./ convention", async () => {
      // The finish names a photo by the prefix it found the manifest at;
      // in a `./`-written archive either spelling is the same file.
      const writer = new ZipWriter(new BlobWriter('application/zip'), {
        level: 0,
      });
      await writer.add('./tour.json', new TextReader('{"version":1}'));
      await writer.add('./content/gone.jpg', new TextReader('gone'));
      await writer.add('./content/kept.jpg', new TextReader('kept'));
      const input = await writer.close();
      const out = await rebuildZipWithEntries(input, [], {
        remove: ['content/gone.jpg'],
      });
      expect([...(await entryBytes(out)).keys()].sort()).toEqual([
        './content/kept.jpg',
        './tour.json',
      ]);
    });

    it('ignores a removal the archive does not carry (a photo that never reached it)', async () => {
      const input = await recordingLikeZip();
      const out = await rebuildZipWithEntries(input, [], {
        remove: ['content/never-uploaded.jpg'],
      });
      expect([...(await entryBytes(out)).keys()].sort()).toEqual([
        'actions/000001.json',
        'images/frame_000001.jpg',
        'session.json',
      ]);
    });

    it('refuses a path that is both removed and written - the call contradicts itself', async () => {
      const writer = new ZipWriter(new BlobWriter('application/zip'), {
        level: 0,
      });
      await writer.add('./session.json', new TextReader('{}'));
      const input = await writer.close();
      await expect(
        rebuildZipWithEntries(
          input,
          [{ path: 'session.json', data: '{"new":true}' }],
          { remove: ['./session.json'] }
        )
      ).rejects.toThrow(/both removed and written/);
    });

    it('refuses the contradiction on a FLAT archive too, when only the removal carries the ./ (PR #531 review)', async () => {
      // Why this test matters: a review read the two sides' `./` rules as
      // disagreeing on a flat archive, so this exact call would pass
      // silently. Both spellings name one file to every reader, so it must
      // be refused. (A NEW `./` entry on a flat archive never gets here: it
      // is refused earlier as an unsafe path.)
      const input = await recordingLikeZip();
      await expect(
        rebuildZipWithEntries(input, [{ path: 'content/a.jpg', data: 'x' }], {
          remove: ['./content/a.jpg'],
        })
      ).rejects.toThrow(/both removed and written/);
    });

    it('counts removed entries out of the progress total', async () => {
      const seen: [number, number][] = [];
      await rebuildZipWithEntries(await recordingLikeZip(), [], {
        remove: ['images/frame_000001.jpg'],
        onProgress: (done, total) => seen.push([done, total]),
      });
      expect(seen).toEqual([
        [1, 2],
        [2, 2],
        [2, 2],
      ]);
    });
  });

  it('THROWS on an unsafe new path, an unwritable payload, and a non-zip input - never returns the input', async () => {
    const input = await recordingLikeZip();
    await expect(
      rebuildZipWithEntries(input, [{ path: '../evil', data: 'x' }])
    ).rejects.toBeInstanceOf(ZipPackagingError);
    await expect(
      rebuildZipWithEntries(input, [
        { path: 'tour.json', data: undefined as unknown as string },
      ])
    ).rejects.toThrow(/no writable data/);
    await expect(
      rebuildZipWithEntries(new Blob(['not a zip at all']), [
        { path: 'tour.json', data: '{}' },
      ])
    ).rejects.toBeInstanceOf(ZipPackagingError);
  });

  it('words a non-zip input as a failed read, with zip.js error as its cause, and closes its reader', async () => {
    // Why: pins the rebuild's error contract and its close, so moving the
    // open into the shared capped open changes neither.
    const close = vi.spyOn(ZipReader.prototype, 'close');
    try {
      const err = await rebuildZipWithEntries(new Blob(['not a zip at all']), [
        { path: 'tour.json', data: '{}' },
      ]).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ZipPackagingError);
      expect((err as Error).message).toMatch(
        /^rebuildZipWithEntries: reading the archive failed: /
      );
      expect((err as Error).cause).toBeInstanceOf(Error);
      expect((err as Error).cause).not.toBeInstanceOf(ZipPackagingError);
      expect(close).toHaveBeenCalledTimes(1);
      // A refusal of the call's own entries is not re-wrapped.
      const input = await recordingLikeZip();
      close.mockClear();
      const own = await rebuildZipWithEntries(input, [
        { path: '../evil', data: 'x' },
      ]).catch((e: unknown) => e);
      expect(own).toBeInstanceOf(ZipPackagingError);
      expect((own as Error).message).not.toMatch(/reading the archive failed/);
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      close.mockRestore();
    }
  });
});

/**
 * Why these tests matter (K0 milestone review R1): the Tour Viewer's Finish
 * rebuilds the zip a tour was opened from, and that zip came from any link
 * or a file someone handed the creator. Read with zip.js's own writer, a
 * carried entry inflated without limit - a few KB of deflated zeros became
 * gigabytes in the creator's tab at the moment they finished walking. The
 * rebuild now lists under the entry cap and inflates under a budget.
 */
describe('rebuildZipWithEntries under the archive caps (K0 milestone review R1)', () => {
  const MiB = 1024 * 1024;

  async function deflatedZip(
    files: Record<string, Uint8Array | string>
  ): Promise<Blob> {
    const writer = new ZipWriter(new BlobWriter('application/zip'), {
      level: 9,
    });
    for (const [name, data] of Object.entries(files)) {
      await writer.add(
        name,
        typeof data === 'string'
          ? new TextReader(data)
          : new Uint8ArrayReader(data)
      );
    }
    return writer.close();
  }

  it('inflates every carried entry under the given budget, refusing a bomb', async () => {
    const zip = await deflatedZip({
      'images/bomb.jpg': new Uint8Array(4 * MiB),
      'tour.json': '{}',
    });
    expect(zip.size).toBeLessThan(64 * 1024);
    const budget = new DecompressionBudget({
      maxEntryBytes: MiB,
      maxTotalBytes: 100 * MiB,
    });
    const err = await rebuildZipWithEntries(
      zip,
      [{ path: 'qr/x.json', data: '{}' }],
      { budget }
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ZipPackagingError);
    expect((err as Error).cause).toBeInstanceOf(ArchiveLimitError);
    expect(((err as Error).cause as ArchiveLimitError).kind).toBe(
      'entry-bytes'
    );
  });

  it('lists the input under the entry cap', async () => {
    const zip = await deflatedZip({ a: 'a', b: 'b', c: 'c' });
    const err = await rebuildZipWithEntries(zip, [], { maxEntries: 2 }).catch(
      (e: unknown) => e
    );
    expect(((err as Error).cause as ArchiveLimitError).kind).toBe(
      'entry-count'
    );
  });

  it('reads the directory under the directory cap', async () => {
    const zip = await deflatedZip({ a: 'a', b: 'b', c: 'c' });
    const err = await rebuildZipWithEntries(zip, [], {
      maxDirectoryBytes: 10,
    }).catch((e: unknown) => e);
    expect(((err as Error).cause as ArchiveLimitError).kind).toBe(
      'directory-bytes'
    );
  });

  it('reads through the capped path even with no options (two records over one payload are refused)', async () => {
    // The default budget's floor is 64 MiB, so a small test cannot reach
    // it; the overlap refusal is what proves the capped read is in use.
    const bytes = new Uint8Array(
      await (
        await deflatedZip({
          a: new Uint8Array(1000),
          b: new Uint8Array(1000),
        })
      ).arrayBuffer()
    );
    const view = new DataView(bytes.buffer);
    const central: number[] = [];
    for (let i = 0; i + 4 <= bytes.length; i += 1) {
      if (view.getUint32(i, true) === 0x02014b50) central.push(i);
    }
    view.setUint32(
      central[1]! + 42,
      view.getUint32(central[0]! + 42, true),
      true
    );
    const err = await rebuildZipWithEntries(
      new Blob([bytes as BlobPart]),
      []
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ZipPackagingError);
    expect(((err as Error).cause as Error).message).toBe(ERR_OVERLAPPING_ENTRY);
  });
});
