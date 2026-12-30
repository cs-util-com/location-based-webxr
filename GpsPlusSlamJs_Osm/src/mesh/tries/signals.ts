/** Trials `signals` (lights and signs on posts) and `stops` (bus and tram stops). */
import type { EnuPoint } from "../enu.js";
import {
  bar,
  drum,
  keepsLeft,
  left,
  P,
  shield,
  step,
  type TryKit,
} from "./kit.js";
import type { NearDetailBuilder } from "../near-details.js";

const REACH_M = 200;
const POST = 0x5b6166;
const DARK = 0x23262a;

/** A light's head at `c`, its lamps to the north. */
function head(
  b: NearDetailBuilder,
  x: number,
  y: number,
  h: number,
  lamps: 2 | 3,
  k = 1,
): void {
  const tall = lamps * 0.3 * k + 0.08;
  b.box(P(x, y, h), { x: 1, y: 0 }, [0.36 * k, 0.24 * k, tall], DARK);
  const colours =
    lamps === 3 ? [0x1b3a2d, 0x43361a, 0xff4a35] : [0x1b3a2d, 0xff4a35];
  colours.forEach((rgb, i) =>
    shield(
      b,
      P(x, y + 0.125 * k + 0.005, h + (0.19 + i * 0.3) * k),
      0.11 * k,
      8,
      rgb,
    ),
  );
}
const post = (b: NearDetailBuilder, h: number, r = 0.06) =>
  drum(b, P(0, 0, 0), r * 1.2, r, h, POST);

function signal(b: NearDetailBuilder): void {
  post(b, 3.5);
  head(b, 0, 0.12, 2.45, 3);
}
/** With an arm over the road, to the model's right (seen by the driver: left). */
function signalArm(b: NearDetailBuilder): void {
  drum(b, P(0, 0, 0), 0.13, 0.09, 6, POST, 8);
  bar(b, P(0, 0, 5.7), P(5.6, 0, 6.0), 0.11, POST);
  head(b, 5.2, 0.12, 5.3, 3, 1.15);
  head(b, 2.2, 0.12, 5.15, 3, 1.15);
  head(b, 0, 0.14, 2.5, 3);
}
function walker(b: NearDetailBuilder): void {
  post(b, 2.9, 0.05);
  head(b, 0, 0.12, 2.1, 2, 0.85);
}
function stop(b: NearDetailBuilder): void {
  post(b, 2.3, 0.035);
  shield(b, P(0, 0.05, 2.35), 0.42, 8, 0xf2f0ea, Math.PI / 8);
  shield(b, P(0, 0.06, 2.35), 0.37, 8, 0xb8322a, Math.PI / 8);
  b.face(
    [
      P(0.25, 0.07, 2.29),
      P(-0.25, 0.07, 2.29),
      P(-0.25, 0.07, 2.41),
      P(0.25, 0.07, 2.41),
    ],
    0xf2f0ea,
  );
}
function giveWay(b: NearDetailBuilder): void {
  post(b, 2.3, 0.035);
  shield(b, P(0, 0.05, 2.4), 0.5, 3, 0xb8322a, -Math.PI / 2);
  shield(b, P(0, 0.06, 2.4), 0.32, 3, 0xf2f0ea, -Math.PI / 2);
}

/** Every way a street leaves a point on it, and what may arrive that way. */
function arms(kit: TryKit, p: EnuPoint) {
  return kit.roads === undefined
    ? []
    : kit.streets
        .all(p, 1.5)
        .filter((s) => s.d < 0.3)
        .flatMap(({ of, dir }) => {
          const oneWay =
            of.feature.tags["oneway"] === "yes" ||
            of.feature.tags["junction"] === "roundabout";
          const [first, last] = [of.points[0]!, of.points.at(-1)!];
          const near = (q: EnuPoint) => Math.hypot(q.x - p.x, q.y - p.y) < 0.5;
          const i = of.points.findIndex(near);
          const before = i > 0 ? of.points[i - 1]! : undefined;
          const after =
            i >= 0 && i + 1 < of.points.length ? of.points[i + 1]! : undefined;
          const unit = (a: EnuPoint, b: EnuPoint) => {
            const l = Math.hypot(b.x - a.x, b.y - a.y);
            return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
          };
          return [
            // Travel along the way arrives from before the point, and against it from after.
            ...(!near(first)
              ? [
                  {
                    of,
                    d: before === undefined ? dir : unit(before, p),
                    forward: true,
                  },
                ]
              : []),
            ...(!near(last) && !oneWay
              ? [
                  {
                    of,
                    d:
                      after === undefined
                        ? { x: -dir.x, y: -dir.y }
                        : unit(after, p),
                    forward: false,
                  },
                ]
              : []),
          ];
        });
}

export function addSignals(kit: TryKit): void {
  const s = keepsLeft(kit.options.frame.origin) ? 1 : -1;
  const lights = kit.nodes.filter(
    (n) => n.tags["highway"] === "traffic_signals",
  );
  const place = (p: EnuPoint, d: EnuPoint, across: number, back: number) =>
    step(step(p, d, -back), left(d), s * across);
  for (const { tags, position } of lights) {
    const p = kit.enu(position);
    if (!kit.has(p)) continue;
    const all = arms(kit, p);
    const isJunction = new Set(all.map((a) => a.of)).size > 1 && all.length > 2;
    const says = tags["traffic_signals:direction"];
    for (const { of, d, forward } of all) {
      if ((says === "forward" && !forward) || (says === "backward" && forward))
        continue;
      const cross = isJunction
        ? Math.max(
            ...all
              .filter((o) => Math.abs(o.d.x * d.x + o.d.y * d.y) < 0.8)
              .map((o) => o.of.widthM / 2),
            0,
          ) + 2.6
        : 0;
      const q = place(p, d, of.widthM / 2 + 0.55, cross);
      if (
        kit.house(q) !== undefined ||
        kit.onStreet(q, 0) ||
        !kit.claim("signal", q, 3)
      )
        continue;
      const arm = Number(of.feature.tags["lanes"] ?? 2) >= 3;
      // THE ARM reaches over the road: mirrored where traffic keeps left.
      kit.put(
        arm ? "signal-arm" : "signal",
        REACH_M,
        arm ? signalArm : signal,
        q,
        { x: -d.x, y: -d.y },
        { size: [-s, 1, 1] },
      );
    }
  }
  for (const { tags, position } of kit.nodes) {
    const p = kit.enu(position);
    if (!kit.has(p)) continue;
    if (
      tags["highway"] === "crossing" &&
      tags["crossing"] === "traffic_signals"
    ) {
      const one = arms(kit, p)[0];
      if (one === undefined) continue;
      for (const side of [1, -1]) {
        const q = step(
          step(p, left(one.d), side * (one.of.widthM / 2 + 0.6)),
          one.d,
          1.7 * side,
        );
        if (
          kit.house(q) !== undefined ||
          kit.onStreet(q) ||
          !kit.claim("signal", q, 2)
        )
          continue;
        kit.put(
          "signal-walk",
          130,
          walker,
          q,
          step({ x: 0, y: 0 }, left(one.d), -side),
        );
      }
    }
    if (tags["highway"] === "stop" || tags["highway"] === "give_way") {
      const says = tags["direction"];
      const all = arms(kit, p);
      const one =
        all.find((a) =>
          says === "backward"
            ? !a.forward
            : says === "forward"
              ? a.forward
              : false,
        ) ?? (all.length > 0 ? nearestEnd(all, kit) : undefined);
      if (one === undefined) continue;
      const q = place(p, one.d, one.of.widthM / 2 + 0.5, 0);
      if (
        kit.house(q) !== undefined ||
        kit.onStreet(q) ||
        !kit.claim("sign", q, 2)
      )
        continue;
      const isStop = tags["highway"] === "stop";
      kit.put(
        isStop ? "sign-stop" : "sign-yield",
        110,
        isStop ? stop : giveWay,
        q,
        { x: -one.d.x, y: -one.d.y },
      );
    }
  }
}

/** Without a direction: the one that leads to the nearer junction. */
function nearestEnd(all: ReturnType<typeof arms>, kit: TryKit) {
  const { frame } = kit.options;
  return all
    .map((a) => {
      const g = a.of.feature.geometry;
      const list = a.forward ? g : [...g].reverse();
      const hits = list
        .map((n, i) =>
          kit.junctions.has(`${n.lat.toFixed(7)},${n.lng.toFixed(7)}`) ? i : -1,
        )
        .filter((i) => i >= 0);
      const end = frame.toEnu(list[hits.at(-1) ?? list.length - 1]!);
      const at = kit.streets.all(end, 1)[0]?.p ?? end;
      return {
        a,
        d:
          hits.length === 0
            ? 1e9
            : Math.hypot(at.x - a.of.points[0]!.x, at.y - a.of.points[0]!.y),
      };
    })
    .sort((m, n) => m.d - n.d)[0]?.a;
}

const GLASS = 0xa9c3cd;
function shelter(b: NearDetailBuilder): void {
  // Its open side is north; the back wall and one end are glass.
  for (const x of [-1.9, 0, 1.9])
    bar(b, P(x, -0.62, 0), P(x, -0.62, 2.4), 0.07, 0x4b5257);
  for (const x of [-1.9, 1.9])
    bar(b, P(x, 0.55, 0), P(x, 0.55, 2.4), 0.07, 0x4b5257);
  b.box(P(0, 0, 2.4), { x: 1, y: 0 }, [4.2, 1.6, 0.12], 0x4b5257);
  b.box(P(0, 0, 2.525), { x: 1, y: 0 }, [4.0, 1.4, 0.02], 0x8b9499);
  for (const x of [-0.95, 0.95])
    b.box(P(x, -0.62, 0.35), { x: 1, y: 0 }, [1.72, 0.02, 1.85], GLASS);
  // The board at its end, lit from inside.
  b.box(P(1.9, -0.03, 0.4), { x: 0, y: 1 }, [1.05, 0.12, 1.75], 0x4b5257);
  b.box(P(1.9, -0.03, 0.5), { x: 0, y: 1 }, [0.93, 0.14, 1.55], 0xffffff);
  b.box(P(-0.5, -0.4, 0.42), { x: 1, y: 0 }, [2.2, 0.36, 0.05], 0x8f6d4b);
  for (const x of [-1.4, 0.4])
    b.box(P(x, -0.4, 0), { x: 1, y: 0 }, [0.06, 0.3, 0.42], 0x4b5257);
  b.face(
    [
      P(-2.1, -0.8, 0.035),
      P(2.1, -0.8, 0.035),
      P(2.1, 0.8, 0.035),
      P(-2.1, 0.8, 0.035),
    ],
    0x8d8b87,
  );
}
function flag(b: NearDetailBuilder): void {
  post(b, 2.9, 0.04);
  b.box(P(0.28, 0, 2.25), { x: 1, y: 0 }, [0.5, 0.05, 0.55], 0xffffff);
  b.box(P(0.28, 0, 2.68), { x: 1, y: 0 }, [0.5, 0.055, 0.12], 0x2d3033);
  b.box(P(0.02, 0.05, 1.2), { x: 1, y: 0 }, [0.34, 0.05, 0.5], 0xe9e7e0);
}

export function addStops(kit: TryKit): void {
  const s = keepsLeft(kit.options.frame.origin) ? 1 : -1;
  for (const { tags, position, id } of kit.nodes) {
    const isBus = tags["highway"] === "bus_stop";
    const isTram =
      tags["public_transport"] === "platform" && tags["tram"] === "yes";
    if (!isBus && !isTram) continue;
    const at = kit.enu(position);
    if (!kit.has(at)) continue;
    const road = kit.streets.all(at, 22)[0];
    if (road === undefined) continue;
    // Off the road where the map puts it on the road: on the side it is on.
    let n = { x: at.x - road.p.x, y: at.y - road.p.y };
    const l = Math.hypot(n.x, n.y);
    n =
      l < 0.4
        ? { x: left(road.dir).x * s, y: left(road.dir).y * s }
        : { x: n.x / l, y: n.y / l };
    const off = Math.max(l, road.of.widthM / 2 + 0.7);
    const q = step(road.p, n, off);
    if (!kit.claim("stop", q, 5)) continue;
    const tint = isTram ? 0xc9463d : 0xe8c33c;
    const toRoad = { x: -n.x, y: -n.y };
    if (kit.house(q) === undefined)
      kit.put("stop-flag", 170, flag, q, road.dir, { tint });
    if (tags["shelter"] !== "yes") continue;
    // The shelter stands behind the edge, where no house is in its way.
    for (const back of [1.9, 1.3, 2.6]) {
      const c = step(
        step(road.p, n, road.of.widthM / 2 + back),
        road.dir,
        s * 3.4,
      );
      const free = [-2, 2].every((x) =>
        [-0.7, 0.7].every((y) => {
          const e = step(step(c, road.dir, x), n, y);
          return kit.house(e) === undefined && !kit.onStreet(e, 0.1);
        }),
      );
      if (!free) continue;
      const boards = [0xd8e3ea, 0xe6c9a8, 0xbfd3c4, 0xd6b4b0];
      kit.put("stop-shelter", 220, shelter, c, toRoad, {
        tint: boards[id % boards.length]!,
      });
      break;
    }
  }
}
