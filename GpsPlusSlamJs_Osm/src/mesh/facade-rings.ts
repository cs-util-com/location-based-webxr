/** TRIAL. The outer rings of an area in ENU metres; none for a line or a point. */
import type { LatLng, OsmFeature } from "../model/osm-feature.js";
import { toGeometry } from "../model/osm-geometry.js";
import type { EnuFrame, EnuPoint } from "./enu.js";

export function outerRingsOf(f: OsmFeature, frame: EnuFrame): EnuPoint[][] {
  if (f.type === "node") return [];
  const made = toGeometry(f);
  if (!made.ok) return [];
  const g = made.geometry;
  const rings: (readonly LatLng[] | undefined)[] =
    g.kind === "polygon"
      ? [g.rings[0]]
      : g.kind === "multipolygon"
        ? g.polygons.map((p) => p[0])
        : [];
  return rings.flatMap((ring) => {
    if (ring === undefined) return [];
    const points = ring.map((p) => frame.toEnu(p));
    const [a, b] = [points[0], points.at(-1)];
    if (a && b && a.x === b.x && a.y === b.y) points.pop();
    return [points];
  });
}
