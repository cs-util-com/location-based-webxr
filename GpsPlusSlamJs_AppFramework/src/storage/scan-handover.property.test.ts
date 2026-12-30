/**
 * Why this test matters: the copy is written, used and deleted by several
 * pages that can die at any step. Whatever the order, a copy that is complete
 * may go for two reasons only: a newer one is complete, or somebody asked for
 * its removal.
 */
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { steppedStorage } from '../test-utils/stepped-storage';
import { packFilesAsZip } from './pack-files-as-zip';
import {
  clearBrokenHandOvers,
  findScan,
  handOverScan,
  removeScan,
  SCAN_HANDOVER,
  takeScan,
} from './scan-handover';

type Trouble = { readonly how: 'die' | 'fail'; readonly at: number } | null;
const trouble: fc.Arbitrary<Trouble> = fc.option(
  fc.record({
    how: fc.constantFrom('die' as const, 'fail' as const),
    at: fc.nat(14),
  }),
  { nil: null, freq: 2 }
);
const step = fc.record({
  does: fc.constantFrom('scan', 'scan', 'find', 'try', 'clear', 'remove'),
  which: fc.nat(5),
  clock: fc.nat(20),
  trouble,
});

/** Whether what must be there is there and whole, and nothing else is there in
 *  half. */
async function expectWhole(
  b: ReturnType<typeof steppedStorage>,
  there: readonly string[]
): Promise<void> {
  for (const x of there) {
    const got = await takeScan(b.tab().nav, x);
    if (got.kind !== 'taken') throw new Error(`${x} is ${got.kind}`);
    await got.letGo();
  }
  // Nothing half written outlives a look.
  const found = await findScan(b.tab().nav, null);
  expect(there.length > 0 ? ['found'] : ['found', 'none']).toContain(
    found.kind
  );
  const keys = await b.keys();
  for (const k of keys)
    expect(keys).toContain(
      k.endsWith('.zip')
        ? k.replace('.zip', '.json')
        : k.replace('.json', '.zip')
    );
}

/** A tab that dies or fails at a step, or none of both. */
function tabWith(b: ReturnType<typeof steppedStorage>, t: Trouble) {
  const page = b.tab();
  if (t?.how === 'die') page.dieAt = t.at;
  if (t?.how === 'fail') page.failAt = t.at;
  return page;
}

it('no order of pages, crashes and failures loses a complete copy', async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(step, { maxLength: 14 }), async (all) => {
      const b = steppedStorage(SCAN_HANDOVER);
      /** Complete copies nobody asked to remove, the newest last. */
      let there: string[] = [];
      /** The removal was asked for, but the page may have died in it. */
      const mayGo = new Set<string>();
      let made = 0;
      for (const { does, which, clock, trouble: t } of all) {
        const page = tabWith(b, t);
        const id = there[which % Math.max(1, there.length)] ?? 'none';
        if (does === 'scan') {
          const mine = `s${String(made++)}`;
          const zip = await packFilesAsZip([
            { path: `images/${mine}.jpg`, data: new Blob([mine]) },
          ]);
          const done = await handOverScan(
            page.nav,
            { id: mine, fileName: `${mine}.zip`, zip },
            { now: () => clock, timer: () => 0 }
          );
          if (done.kind === 'kept') there = [mine];
          else mayGo.add(mine);
        } else if (does === 'find') await findScan(page.nav, null);
        else if (does === 'clear') await clearBrokenHandOvers(page.nav);
        else if (does === 'try') {
          const got = await takeScan(page.nav, id);
          if (got.kind === 'taken') await got.noteTry();
        } else {
          mayGo.add(id);
          there = there.filter((x) => x !== id);
          await removeScan(page.nav, id);
        }
        page.die();
        await expectWhole(b, there);
      }
    }),
    { numRuns: 300 }
  );
});
