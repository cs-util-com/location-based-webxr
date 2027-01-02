import { describe, expect, it } from "vitest";

import { BOX, FRAME, groundOf, wayOf } from "../test-utils/enu-features.js";
import { buildCityTraffic } from "./city-traffic.js";
import { LANE_POINT_FIELDS } from "./traffic-network.js";

const options = {
  frame: FRAME,
  groundHeightM: groundOf(() => 3),
  box: BOX,
  roadLiftM: 0.05,
};

describe("buildCityTraffic", () => {
  // Why this test matters: no town of parked cars alone, and none that drives
  // between empty kerbs: both come from one call, or nothing does.
  it("has both: what drives and what stands", () => {
    const street = wayOf(
      1,
      { highway: "residential", width: "9", "parking:both": "lane" },
      [
        [-100, 0],
        [100, 0],
      ],
    );
    const traffic = buildCityTraffic([street], options)!;
    expect(traffic.network.lanes.length).toBeGreaterThan(0);
    expect(traffic.parked.length).toBeGreaterThan(0);
    expect(traffic).toMatchObject({ area: "europe", left: false });
    const path = wayOf(2, { highway: "footway" }, [
      [0, 0],
      [9, 9],
    ]);
    expect(buildCityTraffic([path], options)).toBeUndefined();
    expect(buildCityTraffic([], options)).toBeUndefined();
  });

  // Why this test matters: over a river a car on the height of the ground
  // drives through the water under its bridge.
  it("drives over a bridge on its deck", () => {
    const valley = (x: number) => (Math.abs(x) < 60 ? -9 : 0);
    const features = [
      wayOf(1, { highway: "secondary" }, [
        [-200, 0],
        [-70, 0],
      ]),
      wayOf(2, { highway: "secondary", bridge: "yes", layer: "1" }, [
        [-70, 0],
        [-30, 0],
        [30, 0],
        [70, 0],
      ]),
      wayOf(3, { highway: "secondary" }, [
        [70, 0],
        [200, 0],
      ]),
    ];
    const { network } = buildCityTraffic(features, {
      ...options,
      groundHeightM: groundOf(valley),
    })!;
    const overValley: number[] = [];
    for (let i = 0; i < network.points.length; i += LANE_POINT_FIELDS) {
      if (Math.abs(network.points[i]!) < 50)
        overValley.push(network.points[i + 1]!);
    }
    expect(overValley.length).toBeGreaterThan(10);
    expect(Math.min(...overValley)).toBeGreaterThan(-0.5);
  });
});
