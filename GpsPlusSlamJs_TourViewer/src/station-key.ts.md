# station-key.ts

## Purpose

One prefix for a station wherever items and stations share one list of
ids. The manifest keeps separate id spaces for them, so an item and a
station may carry the same id; `station:<id>` tells the station.

## Public API

- `STATION_PREFIX` (`"station:"`) - what a station's key starts with. The
  editor's selection (`editor/editor-model.ts` re-exports it) and the
  creator's (`creator-selection-slice.ts`) read a station's id behind it.
- `stationKey(id): string` - the key of station `id`: its own entry among a
  visit's alignment picks (`visit-alignment-picks.ts`), and its claim in a
  settle that took it along (`creator-settle.ts`).

## Invariants & assumptions

- A top-level module, so both the pages' top-level modules and `editor/`
  may import it.
- An item's id never starts with the prefix: ids are minted without a colon
  (`newObjectId`, `content-placement.ts`).

## Examples

```ts
picks.objects.get(stationKey(station.id));
```

## Tests

- `editor/selection-ids.property.test.ts` pins the prefix's text;
  `creator-selection-slice.test.ts` and `visit-settle.test.ts` read keys
  made with it.
