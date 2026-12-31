# scan-handover.ts

## Purpose

Hands the recording of a scan from the page that recorded it to the page that makes a splat of it, without a file permission and also hours later: a second copy of the zip in the browser's private storage (`drafts/splat-handover/`), `{id}.zip`, and its record, `{id}.json`. Both pages use this one module, so the order of the steps, the locks and the address are written once.

It is built on `opfs-draft-store.ts` (checked reads and writes), `holdLock` of `save-target.ts` (one Web Lock for each scan, `splat-handover/{id}`) and the capped zip listing of `zip-reader.ts`.

## Public API

- The address
  - `scanAddress(id)`: `/splat/?scan={id}`, the page that then starts the splat.
  - `askedScan(search)`: the id an address asks for; null for none and for anything that is no id.
  - `withoutAskedScan(search)`: the same address part without it.
- The page that records
  - `newScanId()`
  - `handOverScan(nav, { id, fileName, zip }, clock?)`: writes the copy and its record. `{ kind: "kept", scan }`, or `{ kind: "failed", why }` with `no-storage` (no storage or no locks), `not-a-zip`, `not-written`, `not-the-same` (another size or list was read back), `no-record`. Never rejects.
  - `clearBrokenHandOvers(nav)`: clears what a page that died left half written.
- The page that makes the splat
  - `findScan(nav, asked)`: the asked copy, else the newest. `found`, `damaged` (with the file's name where the record tells it), `none`, `gone` (one was asked for and there is no other either), `unreadable` (the storage did not answer). Never rejects.
  - `takeScan(nav, id)`: the copy with its lock, or `held` (another page has it), `gone`, `damaged`, `unreadable`.
    - `noteTry()`: counts a try on the disk; false where it could not be noted.
    - `remove()`: deletes the copy; false where something is left.
    - `letGo()`: another page can take it.
  - `removeScan(nav, id)`: the same deletion for a page that has not taken it; false also where another page has it.
  - `noteReplacedTold(nav, id)`: `replaced` was shown to the person.
- `HandedScan`: `id`, `fileName`, `sizeBytes`, `entries`, `handedAt`, `tries`, `writeMs`, `replaced`.

## Invariants

- **The record makes the copy exist.** It is written last, after the size and the whole list of the copy were read back equal to the zip's. A zip without a record is no copy.
- **The caller has proven the zip in the person's own file before.** This module cannot know it, and it touches nothing but its own folder.
- **A copy goes in two cases only:** a newer one is complete, or the caller asks for it. A copy whose lock another page holds stays; the next look removes it once it is free and older.
- **Deleting takes the record first.** A crash in between leaves a zip without a record, which the next start of either page clears, under the scan's lock: a page that still writes holds it.
- **What could not be read is never taken for absent.** An empty record is: its file is created before its text lands, so it was never written.
- **What lies on the disk decides, not what a write reported:** a write can land and report an error.
- `handedAt` is later than that of every copy that is there, so the newest stays the newest when the clock goes back.
- A record of another version, or one that cannot be understood, is left alone with its zip.
- Without Web Locks nothing is written: nobody could tell a copy being written from a broken one.

## Example

```ts
const done = await handOverScan(navigator, { id: newScanId(), fileName, zip });
if (done.kind === 'kept') location.replace(scanAddress(done.scan.id));

const taken = await takeScan(navigator, id);
if (taken.kind === 'taken' && (await taken.noteTry())) train(taken.file);
```

## Tests

- `scan-handover.test.ts`: each step of the hand-over dying and failing in turn on a storage in memory, a write that lands and reports an error, a record that cannot be read back, other bytes read back; a newer scan, with the clock gone back and with the older one in use; every look at the storage failing in turn; a damaged copy; a copy that is being written; tries; removal dying at each step; the address.
- `scan-handover.property.test.ts`: no order of hand-overs, looks, tries, removals, crashes and failures loses a complete copy or leaves half of one.
