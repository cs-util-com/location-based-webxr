# editor-frame.ts

## Purpose

Turns a splat file (PLY) into the frame splat editors expect, for "Export splat". Our
splats have y up, as the recording does. The files of most trainers have y down, so an
editor turns whatever it opens by 180 degrees about z: ours stood on their heads there.

## Public API

- `toEditorFrame(ply) -> ArrayBuffer` - a copy with the splats 180 degrees about z
  further. Throws for a file that is no splat PLY (`readPly`'s reasons) or lacks a
  turn (`rot_0` to `rot_3`).

## Invariants & assumptions

- **Nothing is rounded:** x and y change their sign, the four numbers of a turn change
  places and signs, and so do the view-dependent colour numbers of an odd order m, which
  are every second one of each degree and channel. Twice is where it began (the turn with
  the other sign, which is the same turn).
- Normals are left alone: the files hold zeros there.
- Only exported files are turned. The splat in the package keeps the recording's frame:
  the viewer, the walked line and `poses.json` are in it.
- Checked in SuperSplat 3.10: both an SPZ and a PLY get its 180 degrees.

Example: `const file = new Blob([toEditorFrame(await ply.arrayBuffer())]);`

## Tests

`editor-frame.property.test.ts`: places, the axes of each splat and its colour from every
side turn together, for every colour degree; twice is the same splat.
