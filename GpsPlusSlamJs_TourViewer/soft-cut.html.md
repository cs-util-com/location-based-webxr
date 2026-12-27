# soft-cut.html

## Purpose

A page to judge by eye whether a cut in a figure's movement can be seen. It is a build entry linked from nothing (served at `/tour/soft-cut.html`).

## What it does

- The king, the jester or the squirrel acts about 12 s with three cuts, by a made-up movement.
- "Hard cut", "Soft cut" and "No cut" (one take). How different the poses at a cut are: "A little", "Clearly", "Turned away".
- A mark lights up at a cut only while "Show the cuts" is on, so that one can first try to find them.
- A tap on the stage plays again, a drag looks from another side, two fingers go nearer.
- It has no sound, keeps nothing and sends nothing.

## Code

- `src/checks/soft-cut/soft-cut-page.ts` (the page), `made-up-take.ts` (the movement), `src/theater/soft-cut.ts` (what is judged). Looks: `design.css`, `src/theater/theater.css`, and a block of its own.

## Tests

- `src/checks/soft-cut/soft-cut-page.test.ts` runs this page's markup in jsdom.
- Whether a cut is seen, only an eye can tell.
