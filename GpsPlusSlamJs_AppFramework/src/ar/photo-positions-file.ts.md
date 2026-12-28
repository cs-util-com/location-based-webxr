# photo-positions-file.ts

## Purpose

The file `photo-positions/1.json` of a recording's zip: the photo positions
calculated after the recording, so that no other device has to spend minutes on
them again. One entry per piece of the walk whose result was usable; a piece
that is missing is calculated by whoever needs it.

## The file

```json
{
  "format": 1,
  "calculation": 1,
  "library": "1.33.0",
  "pieces": [
    {
      "lens": {
        "fx": 500,
        "fy": 501,
        "cx": 319.5,
        "cy": 239.5,
        "k": 0.02,
        "k2": -0.01
      },
      "photoSize": { "width": 640, "height": 480 },
      "photos": [
        {
          "file": "images/frame-000001.jpg",
          "position": [1, 1.5, -2],
          "rotation": [0, 0.6, 0, 0.8],
          "heldOut": false,
          "carried": false
        }
      ]
    }
  ]
}
```

- `format`: the number of this layout.
- `calculation`: which calculation made the positions
  (`PHOTO_POSITIONS_CALCULATION`). Raise the constant when a new library version
  gives other positions for the same photos.
- `library`: the version of `gps-plus-slam-js`, for a person who looks for a
  fault. It decides nothing.
- `file`: the photo as its capture names it (`imageFile`), relative to the
  recording's folder, so that a re-zip into a folder changes nothing.

**Units and conventions are those `requestPhotoPoses` gives back**
([photo-poses.ts.md](photo-poses.ts.md)), stored unchanged:

- `position`: the camera's place in metres in the recording's raw WebXR space
  (x right, y up, z backwards, the recording's AR origin), like the recorded pose.
- `rotation`: `[x, y, z, w]`, a unit quaternion that turns camera axes into that
  space; the camera looks along its -z.
- `heldOut`: kept out of training and of every other photo's position.
- `carried`: too few points of its own, moved along with its neighbours. A
  held-out photo like this is no measure of quality.
- `lens`: `fx`, `fy`, `cx`, `cy` in pixels of the photos as files, with **pixel
  centres at whole numbers**: add 0.5 to `cx` and `cy` where they lie at halves.
  `k` and `k2` have no unit: x and y over depth are stretched by
  `1 + k r^2 + k2 r^4`. **The positions are right only together with this lens.**
- `photoSize`: the size in pixels of the photo files the lens belongs to. In a
  copy of the recording whose photos were made smaller, the lens has to be
  scaled by the photos' size over this one.

**A stored piece fits a piece of the walk only when the photo files AND each
photo's `heldOut` are the same.** The names alone are not enough: with another
choice of held-out photos a short walk is still one piece of the same photos,
but photos that now measure the quality would have helped to place the others.

## Public API

- `writePhotoPositions(positions) -> string`: compact JSON. Throws a
  `RangeError` for positions the reader would refuse, so a mistake shows where the
  file is made.
- `readPhotoPositions(text) -> PhotoPositionsRead`: **never throws.**
  - `{ kind: 'read', positions }`: every value checked; unknown fields dropped.
  - `{ kind: 'other-format', format }`: `format` is a number other than 1. Not
    damaged; nothing else of the file is looked at.
  - `{ kind: 'refused', reason }`: a sentence naming the piece and the photo by
    their number, never a text out of the file.
- `PHOTO_POSITIONS_ENTRY`: `photo-positions/1.json`, relative to the recording's
  folder.
- `PHOTO_POSITIONS_CALCULATION`: the number to write. The reader hands back
  any whole number from 1; whether to use another one is the caller's decision.
- `PHOTO_POSITIONS_LIMITS`: `maxChars` (8 million, about 30,000 photos),
  `maxPieces` (1000, about 90 km) and `maxPhotosPerPiece` (5000).
- Types: `PhotoPositions`, `PhotoPositionsPiece`, `StoredPhotoPosition`,
  `PhotoPositionsRead`.

## Invariants & assumptions

- **Checked on reading:** the size before parsing, every type, finite numbers
  (JSON's `1e999` reads as infinity), focal lengths above zero, a photo size
  of whole pixels, rotations of
  length 1 within 1e-4 (a float32 one is off by 1e-7; at 1e-4 a point 10 m
  away moves by 2 mm), file names of 1 to 1000 characters, no photo twice in a
  piece.
- **The same photo may stand in two pieces:** neighbours share the photos at
  their seam, each with the position of its own calculation.
- **Not checked:** how far a position lies from the recorded one (a crafted
  file can hold any finite number, so the caller compares them), whether the photos exist in the zip, whether a piece is one of
  the walk's, and whether the lens folds back inside the picture. The caller knows
  the walk and the photos.
- A file name is only compared, never used as a path.
- Cap the read of the zip entry too: the text is in memory before it gets here.
- `-0` comes back as `0`; every other number comes back exactly.

## Examples

```ts
const text = writePhotoPositions({
  calculation: PHOTO_POSITIONS_CALCULATION,
  library: '1.33.0',
  pieces: [{ lens, photoSize, photos }],
});
const read = readPhotoPositions(text);
if (read.kind === 'read') use(read.positions.pieces);
```

## Tests

- `photo-positions-file.test.ts`: the written names, a photo in two pieces,
  unknown fields, other formats, every refusal, each limit at and past it, the
  writer's throw.
- `photo-positions-file.property.test.ts`: what is written is read back the same.
