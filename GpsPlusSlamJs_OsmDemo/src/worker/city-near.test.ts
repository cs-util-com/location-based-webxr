import { cityGround, enuFrameAt, type OsmFeature } from "osm-h3";
import { describe, expect, it } from "vitest";

import { cityDetailAtBoot } from "../city-detail.js";
import { groundLift } from "../layer-order.js";
import { buildCityNear } from "./city-near.js";

const frame = enuFrameAt({ lat: 50, lng: 7 });
const place = (x: number, y: number) => frame.toLatLng({ x, y });

const stairsAt = (x: number): OsmFeature => ({
  type: "way",
  id: x + 1,
  tags: { highway: "steps" },
  geometry: [place(x, 0), place(x, 10)],
});

const build = (features: readonly OsmFeature[], reach: number, search = "") => {
  const [low, high] = [place(-reach, -reach), place(reach, reach)];
  return buildCityNear({
    features,
    ground: cityGround(frame, undefined),
    grid: undefined,
    window: {
      south: low.lat,
      west: low.lng,
      north: high.lat,
      east: high.lng,
    },
    scheme: "painted",
    detail: cityDetailAtBoot(search),
  });
};

describe("buildCityNear", () => {
  // Why this test matters: beyond the painted ground no map is held, and
  // beyond the fine heights nothing knows where the ground is.
  it("builds what lies on the ground that is drawn, and nothing beyond", () => {
    const { mesh } = build([stairsAt(0), stairsAt(300)], 200);
    const east = mesh.positions.filter((_, i) => i % 3 === 0);
    expect(mesh.indices.length).toBeGreaterThan(0);
    expect(Math.max(...east)).toBeLessThan(5);
    expect(build([stairsAt(2600)], 5000).mesh.indices).toHaveLength(0);
  });

  // Why this test matters: the page lifts its paths over the ground. Steps
  // built for the ground itself would lie under their own path.
  it("puts the steps over the path as the page draws it", () => {
    const { positions } = build([stairsAt(0)], 200).mesh;
    const heights = positions.filter((_, i) => i % 3 === 1);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(
      groundLift("roads") - 1e-6,
    );
  });

  // Why this test matters: the worker builds grass for a page that draws it,
  // and every other link must not pay for it.
  it("works out grass only for a link that asks for it", () => {
    expect(build([stairsAt(0)], 200).grass).toBeUndefined();
    const { grass } = build([stairsAt(0)], 200, "?grass=a");
    expect(grass?.tiles.some((tile) => tile !== 0)).toBe(true);
  });
});
