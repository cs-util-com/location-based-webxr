# corrected-job.ts

## Purpose

Turns a stretch's planned job and the answer of the pose worker into the job on
corrected camera positions. Depth readings carry a camera pose of their own, so
they would stay behind without an error; here everything that hangs on a camera
moves with it.

## Public API

- `correctedJob(job, corrected, given) -> CorrectedJob`
  - `job`: the job as planned (`planWindowJob`), left as it is.
  - `corrected`: the photos and the lens of a `used: true` answer of
    `requestPhotoPoses` for the job's photos, each numbered by its place in
    `job.photos`; or stored ones brought into that form (`piece-positions.ts`).
  - `given`: the size of the photos as files; for stored positions the size stored
    with them.
  - `{ kind: "corrected", job, bend }`: the job to train and the bend the photos must
    be freed from (`camera-lens.ts`).
  - `{ kind: "unusable", why }`: the lens folds back or has a value that is no
    number (a photo size of 0 too), a photo came back without a position, or every
    held-out photo was only carried along, so nothing could judge the splat. The
    planned job is then trained.

## What changes and what does not

- **Moved:** each photo's camera (rotation, translation, focal lengths, centre), its
  pose (its shell points grow from it), its depth samples, by the way from the
  recorded to the corrected pose, and the positions the crop reads.
- **The lens** comes in pixels of the photos as files, with pixel centres at whole
  numbers. Half a pixel is added to its centre, then it is brought to the size the
  job's cameras count in. The two sizes are the same in a normal recording.
- **A held-out photo that was only carried along by its neighbours leaves the job:**
  it would score the splat for its own wrong place. One to train on stays.
  The walk's mean (`walk-verdict.ts`) still weights the stretch by its planned number
  of held-out photos: the weight says how much of the walk the stretch covers.
- **Not changed:** steps, limits, distances and memory; the cutting of the walk and
  the walked line are made elsewhere from the recorded positions, since the
  correction is a few centimetres.
- A sample near two photos is in both lists and moves with each.

## Tests

`corrected-job.test.ts`: a planted move of a whole stretch moves cameras, depth
points, shell and crop positions by it; the rest and the given job unchanged; the
photos that leave; the lens at another photo size; what is unusable.
`corrected-job.property.test.ts`: any rigid move keeps each reading in its place
relative to its photo.
