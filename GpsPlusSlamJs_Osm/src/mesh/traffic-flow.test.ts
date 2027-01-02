import { describe, expect, it } from "vitest";

import {
  BOX,
  FRAME,
  groundOf,
  nodeOf,
  wayOf,
} from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import {
  createTrafficFlow,
  isCrossingTaken,
  lightAt,
  MOVING_FIELDS,
  type TrafficFlow,
} from "./traffic-flow.js";
import {
  buildTrafficNetwork,
  LANE,
  LANE_FIELDS,
  LANE_POINT_FIELDS,
  trafficRoads,
  type TrafficNetwork,
} from "./traffic-network.js";
import { VEHICLE_KINDS, VEHICLE_SIZE_M } from "./vehicle-kinds.js";

const ROAD_LIFT_M = 0.05;

function networkOf(
  features: readonly OsmFeature[],
  { left = false, height = (_x: number, _y: number): number => 0 } = {},
) {
  const options = {
    frame: FRAME,
    groundHeightM: groundOf(height),
    box: BOX,
    roadLiftM: ROAD_LIFT_M,
    left,
    cyclistsPerKm: 5,
  };
  const roads = trafficRoads(features, options);
  return { roads, network: buildTrafficNetwork(features, roads, options) };
}

/** Streets every 100 m both ways, the middle one each way with lights. */
function town(tags: Record<string, string> = {}): OsmFeature[] {
  const steps = [-300, -200, -100, 0, 100, 200, 300];
  const streets = steps.flatMap((at, i) => [
    wayOf(
      10 + i,
      { highway: at === 0 ? "secondary" : "residential", ...tags },
      steps.map((x) => [x, at] as const),
    ),
    wayOf(
      30 + i,
      { highway: at === 0 ? "secondary" : "tertiary", ...tags },
      steps.map((y) => [at, y] as const),
    ),
  ]);
  return [...streets, nodeOf(1, { highway: "traffic_signals" }, [0, 0])];
}

interface Seen {
  readonly x: number;
  readonly up: number;
  readonly north: number;
  readonly heading: number;
  readonly kind: (typeof VEHICLE_KINDS)[number];
  readonly seed: number;
  readonly shown: number;
  readonly gone: number;
}

const seen = (flow: TrafficFlow): Seen[] =>
  Array.from({ length: flow.count }, (_, i) => {
    const at = (field: number) => flow.vehicles[i * MOVING_FIELDS + field]!;
    return {
      x: at(0),
      up: at(1),
      north: -at(2),
      heading: at(3),
      kind: VEHICLE_KINDS[at(6)]!,
      seed: at(7),
      shown: at(8),
      gone: at(10),
    };
  });

/** Whether two cars overlap, each as circles along its length. */
function overlap(a: Seen, b: Seen): boolean {
  const circles = (car: Seen) => {
    const [length, width] = VEHICLE_SIZE_M[car.kind];
    const r = width * 0.42;
    const count = Math.max(2, Math.ceil(length / width));
    return Array.from({ length: count }, (_, k) => {
      const along = -length / 2 + r + ((length - 2 * r) * k) / (count - 1);
      return {
        x: car.x + Math.sin(car.heading) * along,
        y: car.north + Math.cos(car.heading) * along,
        r,
      };
    });
  };
  const others = circles(b);
  return circles(a).some((p) =>
    others.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < p.r + q.r),
  );
}

const run = (
  network: TrafficNetwork,
  seconds: number,
  each: (flow: TrafficFlow) => void,
  { left = false } = {},
): TrafficFlow => {
  const flow = createTrafficFlow(network, { area: "europe", left });
  for (let s = 0; s < seconds; s += 0.1) {
    flow.step(0.1, { x: 0, z: 0 });
    each(flow);
  }
  return flow;
};

describe("createTrafficFlow", () => {
  it("drives cars through a town without one in another", () => {
    // WHY: cars that pass through each other are what makes traffic look
    // wrong at once; every rule of the junctions is there to prevent it.
    const { network } = networkOf(town());
    let [pairs, looks, cars] = [0, 0, 0];
    run(network, 180, (flow) => {
      looks += 1;
      if (looks % 5 !== 0) return;
      const all = seen(flow).filter(({ shown }) => shown > 0.5);
      cars = Math.max(cars, all.length);
      for (let i = 0; i < all.length; i += 1) {
        for (let j = 0; j < i; j += 1) {
          const [a, b] = [all[i]!, all[j]!];
          if (Math.hypot(a.x - b.x, a.north - b.north) > 14) continue;
          // A bus swings out over the corner of a narrow street's end.
          if (
            Math.max(...[a, b].map(({ kind }) => VEHICLE_SIZE_M[kind][0])) > 7
          )
            continue;
          if (overlap(a, b)) pairs += 1;
        }
      }
    });
    expect(cars).toBeGreaterThan(40);
    expect(pairs).toBe(0);
  });

  it("keeps going: most cars move, and none waits for ever", () => {
    // WHY: junction rules that are only careful end in a town that stands.
    const { network } = networkOf(town());
    const before = new Map<number, number>();
    const flow = run(network, 120, () => undefined);
    for (const car of seen(flow)) before.set(car.seed, car.gone);
    for (let s = 0; s < 60; s += 0.1) flow.step(0.1, { x: 0, z: 0 });
    const went = seen(flow).flatMap(({ seed, gone }) =>
      before.has(seed) ? [gone - before.get(seed)!] : [],
    );
    const mean = went.reduce((sum, m) => sum + m, 0) / went.length;
    expect(mean).toBeGreaterThan(150);
    expect(Math.min(...went)).toBeGreaterThan(1);
  });

  it("keeps to the right side of the street, or to the left one", () => {
    // WHY: the side is the first thing a person who lives there would see.
    const street = [
      wayOf(1, { highway: "secondary" }, [
        [-400, 0],
        [400, 0],
      ]),
    ];
    for (const left of [false, true]) {
      const { network } = networkOf(street, { left });
      const flow = run(network, 5, () => undefined, { left });
      const all = seen(flow);
      expect(all.length).toBeGreaterThan(5);
      for (const { heading, north } of all) {
        const isEastbound = Math.sin(heading) > 0;
        // Eastbound and on the right is south of the middle.
        expect(north < 0).toBe(isEastbound !== left);
        expect(Math.abs(north)).toBeGreaterThan(0.8);
      }
    }
  });

  it("stands on the drawn road, on slopes and over a hill", () => {
    // WHY: a road is a straight chord over its ground, so a car at the height
    // of the ground sinks into its street or floats over it.
    const hill = (x: number, y: number) =>
      6 * Math.sin(x / 40) + 4 * Math.cos(y / 55) + x * 0.05;
    const { network, roads } = networkOf(town(), { height: hill });
    let most = 0;
    run(network, 40, (flow) => {
      for (const { x, up, north, heading, kind } of seen(flow)) {
        const half = VEHICLE_SIZE_M[kind][0] * 0.3;
        // Between its axles a car stands where the road under both is.
        const under = [-half, half].map((along) => {
          const p = {
            x: x + Math.sin(heading) * along,
            y: north + Math.cos(heading) * along,
          };
          return Math.max(
            ...roads.map(({ heightAt }) => heightAt(p) ?? -Infinity),
          );
        });
        if (under.some((height) => height === -Infinity)) continue;
        most = Math.max(most, Math.abs(up - (under[0]! + under[1]!) / 2));
      }
    });
    expect(most).toBeLessThan(0.15);
  });

  it("has all four wheels on a hillside, whichever way it drives", () => {
    // WHY: tilted to the wrong side, a car has two wheels in the road and two
    // in the air, and its height in the middle says nothing of it.
    const side = (x: number, y: number) => 0.12 * y + 0.05 * x;
    const { network } = networkOf(town(), { height: side });
    let most = 0;
    run(network, 40, (flow) => {
      for (let i = 0; i < flow.count; i += 1) {
        const [x, up, back, heading, ahead, right] = [
          ...flow.vehicles.subarray(i * MOVING_FIELDS, i * MOVING_FIELDS + 6),
        ] as [number, number, number, number, number, number];
        const [c, s] = [Math.cos(heading), Math.sin(heading)];
        for (const [f, r] of [
          [1.4, 0.75],
          [1.4, -0.75],
          [-1.4, 0.75],
          [-1.4, -0.75],
        ] as const) {
          const ground = side(x + s * f + c * r, -back + c * f - s * r);
          const wheel = up + ahead * f + right * r;
          most = Math.max(most, Math.abs(wheel - ground));
        }
      }
    });
    // The road itself lies up to 9 cm over the ground.
    expect(most).toBeLessThan(0.16);
  });

  it("holds the cars before a red light", () => {
    // WHY: a light means nothing when cars run it.
    const { network } = networkOf(town());
    const gates = Array.from(
      { length: network.lanes.length / LANE_FIELDS },
      (_, i) => network.lanes.subarray(i * LANE_FIELDS, (i + 1) * LANE_FIELDS),
    ).filter((lane) => lane[LANE.end]! >= 2);
    expect(gates).toHaveLength(4);
    const ends = gates.map((lane) => {
      const at =
        (lane[LANE.firstPoint]! + lane[LANE.points]! - 1) * LANE_POINT_FIELDS;
      const node = lane[LANE.endNode]!;
      return {
        x: network.points[at]!,
        north: -network.points[at + 2]!,
        junction: network.nodes[node * 4 + 3]!,
        isSecond: lane[LANE.end] === 3,
      };
    });
    const before = new Map<number, { x: number; north: number }>();
    let [ran, waited] = [0, 0];
    run(network, 200, (flow) => {
      for (const car of seen(flow)) {
        const was = before.get(car.seed);
        before.set(car.seed, car);
        if (was === undefined) continue;
        const reds = ends.filter(
          ({ junction, isSecond }) =>
            lightAt(flow.timeS, junction, isSecond) === "red",
        );
        for (const { x, north } of reds) {
          const [ux, uy] = [
            -x / Math.hypot(x, north),
            -north / Math.hypot(x, north),
          ];
          const nose = VEHICLE_SIZE_M[car.kind][0] / 2;
          const beside = Math.abs((car.x - x) * uy - (car.north - north) * ux);
          const ahead = Math.sin(car.heading) * ux + Math.cos(car.heading) * uy;
          if (beside > 1 || ahead < 0.9) continue;
          const along = (q: { x: number; north: number }) =>
            (q.x - x) * ux + (q.north - north) * uy + nose;
          const [then, now] = [along(was), along(car)];
          ran += Number(then < -0.2 && now >= 0.3);
          waited += Number(now < 0 && now > -6 && now === then);
        }
      }
    });
    expect(ran).toBe(0);
    expect(waited).toBeGreaterThan(0);
  });

  it("holds the cars before a crossing while people walk", () => {
    // WHY: asked for by name, and the walkers' times come from the same rule.
    const { network } = networkOf([
      wayOf(1, { highway: "secondary" }, [
        [-400, 0],
        [0, 0],
        [400, 0],
      ]),
      nodeOf(2, { highway: "crossing", crossing: "zebra" }, [0, 0]),
    ]);
    expect(network.stops).toHaveLength(8);
    let [onIt, taken] = [0, 0];
    let since = 0;
    run(network, 240, (flow) => {
      since = isCrossingTaken(flow.timeS, 0, false) ? since + 0.1 : 0;
      // Who was on it when the people came has left after a moment.
      if (since < 2) return;
      taken += 1;
      onIt += seen(flow).filter(({ x }) => Math.abs(x) < 1).length;
    });
    expect(taken).toBeGreaterThan(50);
    expect(onIt).toBe(0);
  });

  it("does the same for the same steps, and nothing odd for odd ones", () => {
    // WHY: a visit has to look like the last one, and a page that slept or a
    // pose that is not there yet must not throw the cars off the map.
    const { network } = networkOf(town());
    const [a, b] = [0, 1].map(() => run(network, 20, () => undefined));
    expect(a!.vehicles).toEqual(b!.vehicles);
    a!.step(NaN, { x: 0, z: 0 });
    a!.step(0.1, { x: NaN, z: 0 });
    a!.step(1e9, { x: 0, z: 0 });
    a!.step(0.1, { x: 250, z: 100 });
    expect(a!.vehicles.every(Number.isFinite)).toBe(true);
    const empty = createTrafficFlow(networkOf([]).network, {
      area: "japan",
      left: true,
    });
    empty.step(1, { x: 0, z: 0 });
    expect(empty.count).toBe(0);
  });
});
