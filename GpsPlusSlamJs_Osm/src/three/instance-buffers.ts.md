# `three/instance-buffers.ts`

## Purpose

Writes part of an instanced mesh's buffers. Shared by the modules that draw a chosen subset of their instances (`trunk-trees.ts`, `instance-sight.ts`). Package-internal.

## Public API

- `copyItem(source, from, target, to, n)`: copies the `n` floats of item `from` into item `to`. A missing source float reads 0.
- `uploadPrefix(attribute, count)`: marks only the first `count` items for the next upload. Does nothing for `null` or a count of 0.

## Invariants & assumptions

- Neither allocates per item: both run over thousands of instances while the user moves.
- `uploadPrefix` replaces earlier ranges, so the caller rewrites the whole prefix each time.

## Examples

```ts
copyItem(all.array, 7, mesh.instanceMatrix.array, 0, 16);
uploadPrefix(mesh.instanceMatrix, 1);
```

## Tests

Through its users: `trunk-trees.test.ts` (only the written prefix is marked for upload) and `instance-sight.test.ts`.
