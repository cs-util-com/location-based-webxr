# `city-part-fixture.ts`

## Purpose

City parts and worker replies for tests, so a new field of a part is added in
one place and not in every test.

## Public API

- `FIXTURE_ORIGIN` - the frame origin of every fixture part.
- `cityPart(over?)` - a part with no geometry; `over` fills in what the test is
  about.
- `builtCity(part?, regions?)` - what a pass brings that built `part`, or
  built nothing.

## Invariants & assumptions

- Test-only: no production module imports it.

## Examples

```ts
cityPart({ cell: "a", roadCount: 2 });
```

## Tests

Used by `held-city.test.ts`, `city-parts.test.ts`, `city-look.test.ts` and
`refresh-cycle.test.ts`.
