# Video and audio metadata: follow-ups

The editor strips the metadata of every picture a creator adds
(`src/editor/picture-metadata.ts`, run by `readTourFile` in
`src/editor/tour-files.ts`) and of the pictures a `.gltf` model names
beside it (`src/editor/model-convert/gltf-repack.ts`). Video and audio
files are not covered. This item was left open when the picture strip
was built.

## Video and audio files keep their metadata

- **Status: open.**
- **What:** a video or audio file a creator adds is stored as it came.
  - An MP4 or MOV from a phone carries where it was recorded: the
    `©xyz` atom in `moov/udta`, often the `meta` box's location keys
    (`com.apple.quicktime.location.ISO6709`), and the creation time in
    `mvhd`.
  - An MP3 can carry ID3 tags (title, artist, comments, sometimes a
    picture with its own Exif); other audio formats have their own tag
    blocks.
- **Why it matters:** the legal page promises the strip for pictures
  only; a creator who reads it may think a recorded clip is cleaned the
  same way.
- **Two ways to close it:**
  - Say it on the legal page (`GpsPlusSlamJs_Landing/legal/index.html`,
    the Tour Viewer part): a video or audio file is kept as it is, with
    any location and other data it holds. Re-pin the page's hash in
    `tests/repo-config/legal-page.test.js`.
  - Or strip it: a container walk like the picture strip's, fail-closed.
    For MP4 that means dropping `udta` and the `meta` box's keys while
    keeping `moov`'s sample tables, whose offsets point into `mdat` (a
    rewrite that moves boxes must fix `stco`/`co64`). For MP3, dropping
    the ID3v2 header and the ID3v1 trailer.
- **Tests either way:** fixtures built from bytes (never a real
  recording), a sweep over box layouts, and the cut-file refusals the
  picture strip has.
