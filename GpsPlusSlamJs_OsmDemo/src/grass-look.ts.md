# `grass-look.ts`

## Purpose

Reads which grass a link asks for near the camera. Without three.js, because the worker
reads the choice too.

## Public API

- `grassLookAtBoot(search, warn?) -> GrassLook | undefined`: `a` (single blades) for
  `grass=a`, undefined without the key. Another value gives undefined and one warning.

## Invariants & assumptions

- Off without the key. The link is read once, at the start.

## Tests

`grass-look.test.ts`.
