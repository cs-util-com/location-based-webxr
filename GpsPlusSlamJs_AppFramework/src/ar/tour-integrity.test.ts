import { expect, it } from 'vitest';
import { DEFAULT_ARCHIVE_LIMITS } from '../storage/archive-limits.js';
import { writeStoreZip } from '../storage/pack-files-as-zip.js';
import {
  DecompressionBudget,
  readZipEntryBlob,
} from '../storage/capped-zip-entries.js';
import { withCappedZipEntries } from '../storage/zip-reader.js';
import {
  buildListedTourFixture,
  buildSignedTourFixture,
  generateFixtureKey,
} from '../test-utils/tour-signing-fixture.js';
import {
  openTourIntegrity,
  checkArchiveCopy,
  WholeArchiveCheck,
  integrityIdentity,
} from './tour-integrity.js';
import { TourIntegrityError } from './tour-signed-manifest.js';

const other = 'fixture signature v1\n';
const limits = DEFAULT_ARCHIVE_LIMITS;

function open(zip: Blob, context?: string) {
  return withCappedZipEntries(
    zip,
    (entries) => {
      const budget = DecompressionBudget.forArchive(zip.size, limits);
      return openTourIntegrity(
        entries,
        async (entry) => {
          const blob = await readZipEntryBlob(
            entry,
            budget,
            'application/octet-stream'
          );
          return new Uint8Array(await blob.arrayBuffer());
        },
        context
      );
    },
    limits
  );
}

// The same key and bytes must work only in the requested context, even
// when a complete copy arrives after the directory has been checked.
it.each([
  ['tour', undefined, other],
  ['custom', other, undefined],
] as const)(
  'refuses a %s signature outside its context',
  async (_, context, wrong) => {
    const { zip } = await buildSignedTourFixture(
      { 'data.txt': 'data' },
      await generateFixtureKey(),
      { context }
    );
    const integrity = await open(zip, context);
    expect(integrity).toMatchObject({ signature: { kind: 'valid' } });
    const failure = { kind: 'bad-signature' };
    await expect(open(zip, wrong)).rejects.toMatchObject(failure);
    await expect(
      checkArchiveCopy(zip, limits, integrity, context)
    ).resolves.toBeUndefined();
    await expect(
      checkArchiveCopy(zip, limits, integrity, wrong)
    ).rejects.toMatchObject(failure);
    const check = new WholeArchiveCheck(limits, context);
    check.bind(integrityIdentity(integrity), () => undefined);
    await check.accept(zip);
    await expect(check.done).resolves.toBe('checked');
    await expect(
      new WholeArchiveCheck(limits, wrong).accept(zip)
    ).rejects.toMatchObject(failure);
  }
);

// Why this matters: an unsigned archive never uses the context, so a wrong
// one would first be noticed when a user opens a signed archive.
it('refuses an unusable signature context on an UNSIGNED archive too', async () => {
  const listed = await buildListedTourFixture({ 'data.txt': 'data' });
  const unlisted = await writeStoreZip(
    [{ path: 'data.txt', data: 'data' }],
    'test'
  );
  const wrong = 'my-format v1';
  for (const zip of [listed.zip, unlisted]) {
    const integrity = await open(zip);
    await expect(open(zip, wrong)).rejects.toThrow(RangeError);
    await expect(
      checkArchiveCopy(zip, limits, integrity, wrong)
    ).rejects.toThrow(RangeError);
  }
  expect(() => new WholeArchiveCheck(limits, wrong)).toThrow(RangeError);
});

it('a whole-archive failure found BEFORE tier 1 finished is reported when tier 1 binds', async () => {
  // Why this matters: a warm download can finish before the open's own
  // checks do. The session needs the failure at bind time to tear down
  // the tour, report the error and evict the copy.
  const { entries } = await buildListedTourFixture({
    'tour.json': JSON.stringify({ version: 2, objects: [] }),
    'content/gate.jpg': 'JPEGDATA',
  });
  const bad = await writeStoreZip(
    entries.map((e) =>
      e.path === 'content/gate.jpg' ? { ...e, data: 'JPEGDATB' } : e
    ),
    'test'
  );
  const check = new WholeArchiveCheck(DEFAULT_ARCHIVE_LIMITS);
  await expect(check.accept(bad)).rejects.toBeInstanceOf(TourIntegrityError);
  const reported: string[] = [];
  check.bind('the-identity-tier-1-found', (err) => reported.push(err.kind));
  expect(reported).toEqual(['hash-mismatch']);
  await expect(check.done).resolves.toBe('failed');
});
