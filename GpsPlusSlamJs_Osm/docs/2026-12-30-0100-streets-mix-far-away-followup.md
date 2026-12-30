# Streets mix with each other far away

Status: open. Found while shared walls were measured
([`doubled-faces.ts`](../src/mesh/doubled-faces.ts.md)).

- **What happens.** Two streets, a pavement or a square that cross lie 0 to 5 mm
  apart (`ROAD_RANK_STEP_M` 5 mm per class, up to 2 mm between two of one class). Near
  the camera that is enough. From about 200 m the depth buffer mixes them, and
  crossings of two colours flicker when the camera moves.
- **How much.** The camera moved by 1 to 5 cm, 836 000 pixels, New York and Prague,
  three directions. More pixels change than with steps of 10 cm, which cannot mix:
  200 to 1 800 at 200 m, 350 to 3 400 at 500 m, 440 to 3 400 at 1 km, 270 to 1 400 at
  2 km. That is at most 0.4 % of the picture, in colours close to each other.
- **What does not help enough.** A reversed depth buffer takes away between a tenth
  and a half of it, a logarithmic one in the vertex shader makes it worse. Steps of
  1 cm take a third to a half, but the zebras would leave the 4 cm that lie under
  the next layer (`OsmDemo/src/layer-order.ts`).
- **Possible fix.** Let the step grow with the distance in the vertex shader: 5 mm up
  to 100 m, 10 cm at 2 km. It needs the lift per vertex and the same patch in every
  material that draws streets. Not tried; the 10 cm above show what it can reach.
