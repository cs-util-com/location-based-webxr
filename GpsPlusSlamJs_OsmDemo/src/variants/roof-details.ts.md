# `roof-details.ts` and `roof-objects.ts`

**Purpose:** small things on roofs (`roofdetails=1` to `3`): chimneys and roof
boxes; also air vents and a parapet; also dormers.

**Public API**

- `roofDetails(look, volumes, tagsOf)`: the boxes as one `Float32Array`,
  `ROOF_ITEM` numbers each (place, yaw, size, colour).
- `roofHeightAt(volume, p)`: the drawn roof's height and fall at a place;
  undefined beside the house.
- `roofDetailObjects(items, again?)`: one instanced mesh per map cell with the
  boxes within 250 m of the camera, picked again after 12 m.

**Rules**

- Nothing on churches, garages, sheds, towers and the like, nor on roofs under
  35 square metres. Workplaces get larger machines and no chimney.
- Every place is drawn from the house's own key, so a visit repeats, and stands
  on the drawn roof, inside the outline.
- A dormer needs a slope of 24 to 66 degrees towards its wall, a roof of
  2.4 m and eaves of 4.5 m; 60 % of such houses have them.

**Limits:** the colours are fixed, not those of the house. Roofs of parts that
another part covers are not recognised.

**Tests:** `roof-details.test.ts`.
