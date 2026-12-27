# `duel-figure.ts`

**Purpose:** the same throw on a mesh from single depth pictures and on cubes.

## Public API

- `Duel(root)`: **throws** when the figure lacks its canvas. A tap throws again.

## Invariants & assumptions

- About ten seconds after a throw the scene stops, or the shimmering would be
  computed for as long as the page is open. The next tap starts it again.
- It never stops with a ball in the air.
- The kick a ball gets from a surface that jumps up is an effect for the eye, not
  a measured force.

## Example

```ts
new Duel(part(document, "#duel"));
```

## Tests

`raw.test.ts` covers the restless surface.
