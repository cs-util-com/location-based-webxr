# `city-windows.ts`

## Purpose

The windows on the city's walls for the page: what the link asks for, and which of
them are lit.

## Public API

- `windowsAtBoot(search, warn?) -> WallWindows | undefined`: the windows of
  `windows=engraved|glass|framed`, fading from `windowfade` metres (20 to 5000,
  default the library's 350). `undefined` without the key and for `off`. An unknown
  look draws none, a fade out of range takes the default; each warns once.
- `lightWindows(windows, { instantMs, place })`: lights them for the sun and the solar
  hour at the place. One uniform write, no rebuild.

## Invariants and assumptions

- Read once at boot, never written to the address. Without the key the worker is not
  asked for windows and the page draws what it always did.
- AR draws none: its buildings wear another material.

## Tests

`city-windows.test.ts`: off, each look, the fade, the warnings, and evening at one
place while it is day at another.
