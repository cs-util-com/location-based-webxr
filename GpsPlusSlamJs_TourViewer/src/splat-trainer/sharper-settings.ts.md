# sharper-settings.ts

## Purpose

What a sharper version trains with: the first version's settings with more
steps and a time limit that grows with them. It trains from the start.

## Public API

- `VersionSettings` - `{ first, sharper }`.
- `sharperSettings(profile, first)` - 8000 steps on a phone; on a computer
  `itersPerFrame` (150) a photo, 8000 to 30000.
- `stepGainOf(stretch, versions)` - the sharper steps over the first ones; 1 or
  less when an address gave the first version as many.
- `runSettings({ window, version, expectedS, lessMemory }, versions)` - the settings a run trains
  with. A sharper run's `deadlineS` is 1200 s per 3000 steps, so 3200 s for 8000,
  or twice `expectedS` when that is more: a device whose steps are slower than
  the usual limit allows would be cut off every time. The preparation's limit stays: a stuck one is as stuck.
  `lessMemory`, the second try of a piece that failed, halves the photo memory
  and the splats (of the library's own 600,000 where nobody set a limit) and
  takes at most 150 photos. Its steps and its time stay.
  A sharper run's steps are those of all the piece's photos, so that a run on
  fewer of them trains for the steps and the minutes that were offered.

## Values

8000 steps gained about 0.3 dB over 3000 in one measurement on one recording:
provisional. A sweep that shows no visible gain would remove the offer.

## Tests

`sharper-settings.test.ts`.
