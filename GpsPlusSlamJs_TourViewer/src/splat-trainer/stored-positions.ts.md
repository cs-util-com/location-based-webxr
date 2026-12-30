# stored-positions.ts

## Purpose

Decides whether stored photo positions hold for the piece about to train. The
recording's zip and the browser's storage are read by the same rule.

## Public API

- `storedPiece(text, wanted) -> StoredPiece`. **Never throws.**
  - `text`: a file of `ar/photo-positions-file` (the framework's), untrusted.
  - `wanted`: lists of `RecordedPhoto` (`file` relative to the recording's folder,
    `heldOut`, the recorded `pose`), tried in their order.
  - `{ kind: "fits", piece, library }` or `{ kind: "unfit", why }`; `why` is for the
    log and names nothing out of the file.
- `joinPositions(texts) -> string | null` - the pieces of several texts in one, each once: of
  two with the same photos the first. A text that cannot be read or is of another
  calculation is left out; null when nothing is left. At most 60 pieces. RangeError where the
  whole is too large for such a file.

## What fits

- `calculation` is `PHOTO_POSITIONS_CALCULATION`.
- **The set of photos and each one's `heldOut` are the same,** in any order. A photo
  more, one less or one held out otherwise is another calculation.
- **The whole piece may serve a part of it.** A card with little memory trains on
  fewer photos than the piece has. The caller gives the whole piece first, then that
  part: positions of the whole piece hold for each of its photos and rest on more of
  them; a calculation over exactly the part is what that device kept itself. One over
  another part does not fit.
- **No photo lies more than 1 m, or is turned more than 7 degrees, from its recorded
  pose.** One that does refuses the whole piece.

## Where 1 m and 7 degrees come from

The calculation judges its own result by how much the way from one photo to the
next changed, and accepts 5 cm and 0.35 degrees. It has no limit for a photo's
distance from its recorded place. The shortest usual piece has 20 photos to train
on (`minFrames`); that many accepted changes, all the same way, are 1 m and 7 degrees.

- **It is a guard against a damaged or made-up file, not a judgement of quality.**
- A tenth of the changes may be larger. Single ones of about 25 cm and 2.5 degrees
  occur in usable results, so a limit below about 0.3 m or 3 degrees would refuse
  right ones. Above that nothing known is decided by the number; a larger one only
  lets a worse made-up file through.
- A right result past the limit costs a new calculation, no more.

## Not checked here

- Whether the lens can be used: `correctedJob` does, for a stored piece as for a
  fresh one. It also brings the lens from `photoSize` to the size of the job's photos.

## Tests

- `stored-positions.test.ts`: the piece among others, whole and part, another
  calculation, damaged and newer files, both limits.
- `stored-positions.property.test.ts`: any changed name, `heldOut`, missing or added
  photo is no match; any order is.
