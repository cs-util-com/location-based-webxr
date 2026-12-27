# Splat viewer, round 2: move freely

A throwaway prototype that compares three ways to move freely through a saved
splat, off the recorded walk. It is wired to no app code; it borrows the file
reader from `../splat-viewer-shared/` and the picture from
`../splat-viewer-r1-b-walk-it-again/stage.js`.

- **Two thumbs:** the left thumb puts a stick down where it lands and moves,
  the right thumb looks. One goes where one looks, so looking up rises.
- **One finger:** a drag looks, a finger held still glides ahead and still
  steers. Two fingers move sideways and up, or closer.
- **Turn it:** a drag turns the place round what stands in the middle, two
  fingers move it or bring it closer.

In all three a double tap goes to what was tapped, and "Back to the walk"
appears once one has left it. On a keyboard: W A S D, Q and E for down and up,
arrows to turn; the wheel goes ahead.

`?way=thumbs|glide|turn` starts with one of them. `move.js` holds the
geometry, `move.test.js` covers it. A file with more stretches than a phone
can hold shows only the first ones.
