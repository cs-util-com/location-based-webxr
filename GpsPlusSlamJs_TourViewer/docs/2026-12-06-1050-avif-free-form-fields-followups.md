# AVIF free-form fields: follow-ups

The picture strip (`src/editor/picture-metadata.ts`) keeps an AVIF as it
came once every box is one it knows and every byte of the `mdat`s is
claimed by an item it keeps. A few fields inside the boxes it keeps are
not checked yet: each could carry a few bytes of text a crafted or
unusual file put there. None of them is where a camera or phone writes
location; they are room, not a known leak.

## Fields inside kept boxes that are not checked

- **Status: open.**
- **What:** fields the strip passes through without bounding them.
  - `hdlr`: the name string after the handler type, and a second `hdlr`
    in the same `meta`.
  - `infe`: the `item_name` string, and the item protection index.
  - `iref`: each reference's own 4-byte type. `avifReferencesFit` checks
    that a reference names items and nothing more, but any type is
    taken; a still picture needs only `dimg`, `auxl`, `thmb` and
    `prem`.
  - `ipma`: bytes after its entries (it is not read to its end), and a
    second `ipma` box.
  - `dref` and `iinf`: the entry counts are not checked against the
    entries that follow.
  - `iloc`: the reserved bits (the low four bits of the sizes byte in
    version 0, and above the construction method in versions 1 and 2).
  - The primary item (`pitm`) with no extents in `iloc`.
- **Why it matters:** the legal page says a picture is stored without
  its metadata. A free-form string is somewhere a tool could write a
  name or a place; a file whose primary item has no data is no picture a
  tour can show.
- **How to close it:** in the same fail-closed way as the rest of the
  walk: refuse a second `hdlr` or `ipma`, an `iref` type off that list, a non-empty `hdlr` name or
  `item_name` past a short bound, a set protection index, entry counts
  that do not match, set reserved bits, a primary item without extents,
  and an `ipma` with bytes after its entries.
- **Tests:** fixtures built from bytes (never a real photo), each case
  refused, and the layout sweep in `picture-metadata.property.test.ts`
  still taken.
