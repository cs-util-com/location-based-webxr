# Memory over repeated page loads: findings

**Status:** measured, nothing to fix. The crash that started it did not come
back.

## Why it was measured

- One browser tab crashed once, on the seventh or eighth page load in a row,
  with a warm town look in the link. The question was whether these looks use
  more memory than the default look or give less of it back.

## What was done

- One tab per look, the same link loaded 20 times in a row, each time until
  the whole ring of blocks was built: Vienna (48.2085, 16.3721), 650 m from
  the camera to its target, 1400 x 900 pixels.
- A headless Chromium on Windows with the real graphics card, on a machine
  busy with other work. After each load: the JS heap of the page, and the
  private memory of the renderer and the graphics process.

## Result

- No crash in 60 loads, and no growth from the first load to the last.
- `scheme=painted`: heap 63-96 MB, renderer 1.0-1.8 GB, graphics process
  485-598 MB.
- `scheme=oldtown`: heap 62-79 MB, renderer 1.1-2.0 GB, graphics process
  484-595 MB.
- `scheme=warmworld`: heap 62-74 MB, renderer 1.5-2.0 GB, graphics process
  500-582 MB.
- So no look differs from another by more than one look differs from load to
  load.

## What it does not say

- The cause of the one crash is unknown. The renderer uses up to 2 GB in
  every look, so a machine short of memory can lose the tab with any of them.
- Phones were not measured.
