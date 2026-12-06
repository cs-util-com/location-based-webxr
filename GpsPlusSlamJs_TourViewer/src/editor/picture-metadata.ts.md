# picture-metadata.ts

## Purpose

Takes the metadata out of a picture file without touching its image data:
where and when it was taken (Exif with GPS), XMP, IPTC, comments, text
chunks and vendor blocks. The editor runs it on every picture a creator
brings in (`tour-files.ts`, before the hash and the first draft write),
so a kept original goes into the tour with nothing but what a decoder
draws; one it cannot read is refused there. The `.gltf` repack
(`model-convert/gltf-repack.ts`) runs it on the pictures it packs too,
and leaves out one it refuses, with a note (the model is still made; the
legal page says so). Pure and dependency-free: bytes in, bytes out, no decode, no
re-encode.

## Public API

- `stripPictureMetadata(bytes): PictureStrip`
  - `{ ok: true, bytes }`: the file without its metadata, never longer
    than the input, the same picture to a decoder.
  - `{ ok: false, reason }`: a file it cannot read to its end, or a
    format it does not know. The reason is for logs and tests; the page
    shows `UNCHECKED_PICTURE` (`tour-files.ts`). Never throws.
- `exifOrientation(exif)`: the Orientation tag (1 to 8) of an Exif body,
  with or without its "Exif\0\0" header, in either byte order; 1 when the
  tag is missing, out of range or does not read.
- `orientationTiff(orientation)`: a 26-byte Exif body holding only that
  orientation (big-endian, one IFD, no link to another).

## Invariants & assumptions

- Fail-closed: a file that does not parse is refused, never passed
  through. A damaged or unknown structure could hide a metadata block the
  strip would otherwise copy as image data. The cost: an unusual but
  valid file is refused, and the creator re-saves it in an image program
  (the refusal's words say so).
- Orientation: kept, not applied. A photo whose Exif says to turn it
  (orientation 2 to 8) gets a minimal Exif block with that one tag, so
  it still stands upright everywhere; an upright one gets none. Applying
  it would mean a decode and a re-encode, which a kept original must not
  have. The minimal block is never longer than the one it replaces.
- Per format:
  - JPEG: keeps APP0 JFIF, APP2 ICC profile (its chunks in order), APP14
    Adobe (the colour transform), every frame, table and scan; drops every
    other APPn (Exif, XMP, extended XMP, MPF, vendor blocks), APP13
    (IPTC), comments, fill bytes and everything after the end marker (a
    motion photo's video). Tables are checked against their lengths, and
    the kept JFIF and Adobe segments against their fields (JFIF: 14 bytes
    and its thumbnail's pixels; Adobe: 12), so no payload rides behind
    them; an unknown marker, a cut segment or an end before any scan is
    refused.
    The scan data is copied as it is (stuffed bytes and restart markers
    included). A JFIF thumbnail (a second, older picture of the scene,
    often uncropped) is dropped: the header goes back with a 0 x 0 one.
    An Ultra HDR photo loses its gain map (the second image after the end
    marker, found through MPF and XMP) and shows as its standard-range
    picture.
  - PNG: keeps the critical chunks and the ancillary ones that change
    how it looks (tRNS, colour space and profile, HDR, background,
    histogram, pixel size, animation). Drops eXIf, tEXt, zTXt, iTXt (XMP
    and ImageMagick's raw profiles ride in these), tIME, every unknown
    ancillary chunk and what follows IEND. The first eXIf becomes the
    minimal one in its place, its CRC computed. An unknown critical chunk,
    a missing IHDR or a cut chunk is refused, and so is a kept chunk whose
    length is not the one its fields fix (`PNG_LENGTHS`: IEND 0, gAMA 4,
    pHYs 9 and the rest; a second IHDR). sBIT, bKGD and tRNS have the
    one length the colour type gives them (tRNS in a palette picture at
    most one byte per entry), hIST exactly two bytes per palette entry. A
    palette (PLTE) belongs to colour types 2, 3 and 6 only, holds 1 to
    256 entries, and for 3 no more entries than its bit depth can index. A known cost: a 4-bit
    palette PNG with a full 256-entry PLTE (some encoders write one) is
    refused; the bound is kept because otherwise up to 720 unused palette
    bytes are room a crafted file could fill. A PNG without IDAT is taken (the
    tests' size-only pictures rely on it); it holds nothing to strip. A
    character PNG loses its
    exchange record (a text chunk): the tour keeps that record in its
    document, and the library's own file is not touched.
  - WebP: the simple format keeps its one bitstream. The extended format
    keeps VP8X, VP8, VP8L, ALPH, ICCP, ANIM and each ANMF frame's header,
    alpha and bitstream; drops EXIF (but for the orientation), XMP and
    unknown chunks, inside frames too. VP8X must be 10 bytes and ANIM 6,
    or the file is refused. The VP8X flags are recomputed (XMP
    cleared, Exif set only when written) and the RIFF size fixed; what
    follows the RIFF is dropped.
  - GIF: has no Exif, but an XMP packet rides in an application
    extension and text in a comment. Keeps the frame controls and the
    loop and colour-profile application extensions (NETSCAPE2.0,
    ANIMEXTS1.0, ICCRGBG1012); drops comments and every other application
    extension, plain text (text drawn over the picture, which no browser
    draws) and what follows the trailer. The frame control and the loop
    count must hold their fields and nothing more. A block it does not
    know, a missing trailer or no image is refused.
  - AVIF: checked, not rewritten (its item locations are absolute
    offsets). Kept as it is when its top level is one `ftyp` (a list of
    whole 4-byte brands and nothing behind it), one `meta` and `mdat`
    boxes; its `meta` holds only known boxes; its properties
    (`iprp`/`ipco`) only the known still-picture properties; its one data
    reference (`dinf`, if any) says "this file"; its primary item and item references
    (`pitm`, `iref`) hold ids of its items and nothing else; every item is an image (av01, grid,
    iovl, iden, tmap); and its `iloc` extents fill every byte of every
    `mdat` and of the `idat`, each extent for an item the list holds (an
    Exif item whose entry alone was deleted is refused). Refused otherwise: an Exif or XMP item, an
    animation (`moov`), a `uuid` box at any level checked, a `free` or
    `skip` box (where a tool leaves a metadata box it "removed" in
    place), media data no item points at (an item dropped, its bytes
    left), an entity group list (`grpl`).
  - Any other bytes are refused.
- What it cannot catch: data hidden inside the image data itself (it
  sees containers, not pixels), and bytes a file was crafted to hide
  inside a field it keeps but does not parse to its end: an ICC
  profile's payload (JPEG, PNG, WebP, GIF and AVIF keep it whole), an
  AVIF handler's name, an AVIF item's name, the brands of its file type
  box, a property's body. The guarantee is for metadata cameras and tools write; a crafted
  file is the creator's own.
- Cost: one pass over the file and one copy of what is kept; no
  allocation per scan byte.

## Examples

```ts
const out = stripPictureMetadata(bytes);
if (!out.ok) return refused(UNCHECKED_PICTURE);
store(out.bytes);
```

## Tests

- `picture-metadata.test.ts`: per format, each metadata block dropped,
  the image data byte-identical, the orientation kept in both byte orders
  and dropped when upright, the kept blocks (JFIF, ICC, Adobe, loop),
  progressive scans (SOF2) with metadata between them, and refusals of cut,
  damaged and unknown structures.
- `picture-metadata.property.test.ts` (fast-check): every combination of
  metadata blocks, sizes, scan and frame counts, byte orders and
  orientations gives no sentinel, the same image data, no growth and a
  stable second run; every AVIF layout (iloc version 0 to 2, base
  offsets, several extents, the idat, several mdats) is kept as it is,
  and refused with a metadata item or unclaimed bytes; every cut of a
  file is refused; changed and random bytes are never answered by the
  catch-all.
- The pictures are built from bytes in `test-support/metadata-pictures.ts`
  (never a real photo); `imageDataOf` there is an independent reader of
  the bytes a decoder draws from.
- `editor-session-files.test.ts` and `tour-files.test.ts`: the strip on
  the add path, before the first draft write, and the ids it gives.
