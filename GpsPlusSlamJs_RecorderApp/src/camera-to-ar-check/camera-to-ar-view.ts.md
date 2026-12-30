# `camera-to-ar-view.ts`

## Purpose

The words of the camera to AR check, without a DOM.

## Public API

- `requestedWay(search)`: the way from `?way=`; anything unknown is
  `stop-first`.
- `timesText(try)`: the three times, "not reached" for a missing one.
- `entryTexts(entries)`: one text per entry, the tries numbered.
- `reportText(state, { browser, build })`: the copied text, with what the
  browser granted.

## Tests

`camera-to-ar-page.test.ts`.
