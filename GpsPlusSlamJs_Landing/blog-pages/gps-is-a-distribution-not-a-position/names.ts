// The words in the picture, on top of everything.

import { DARK, GPS, LIGHT, type Brush } from "./brush";
import { middleOf, toPark } from "./fit";
import {
  clamp,
  dist,
  FLAT,
  item,
  KZ,
  mixV,
  V,
  wrap,
  type Point,
  type Px,
} from "./geometry";
import { oddPlace } from "./ground";
import { BENCH, CODE } from "./park";
import { FEW_AT, RING } from "./scenes";
import { TALL } from "./standing";
import type { Story } from "./story";

/** The place `k` metres of a person above a point. */
const above = ({ view }: Brush, p: Point, k: number): Px => {
  const [x, y] = view.at(p);
  return [x, y - k * view.big];
};

export function paintNames(
  brush: Brush,
  story: Story,
  isTouched: boolean,
): void {
  const { view } = brush;
  const { layers, me, shown } = story;
  // Names of the reported point go to the side away from the person.
  const away = view.at(shown)[0] < view.at(me)[0] ? -1 : 1;
  if (layers.world > 0.02) {
    const p: Px = [view.free.x + (view.isWide ? 178 : 48), view.free.y + 39];
    brush.name("world frame", p, [6, 0], DARK, layers.world);
  }
  nameReport(brush, story, away, isTouched);
  if (layers.phone > 0.02) {
    nameTracks(brush, story);
  }
  nameReadings(brush, story);
  if (layers.mean > 0.02) {
    nameMiddle(brush, story);
  }
  if (layers.aura > 0.02) {
    const bench = view.at(V(BENCH.x - 2, BENCH.y));
    brush.name("the bench", bench, [-10, -46], DARK, layers.aura);
    const [x, y] = view.at(story.label);
    const { s } = view.lens;
    const rim: Px = [x + 3 * s, y + 3 * FLAT * s];
    brush.name("as accurate as GPS", rim, [4, 26], GPS, layers.aura);
  }
  if (layers.ahead > 0.02) {
    nameDistance(brush, story, away);
  }
  brush.name("printed code", view.at(CODE, 4), [26, -20], DARK, layers.code);
}

function nameReport(
  brush: Brush,
  { name, scene, layers, me, shown, bloom }: Story,
  away: number,
  isTouched: boolean,
): void {
  const { s } = brush.view.lens;
  const [x, y] = brush.view.at(shown);
  if (name === "hero" || name === "glass" || name === "samples") {
    const head = above(brush, shown, TALL * KZ);
    brush.name("what it reports", head, [away * 14, -8], GPS, layers.dot);
  }
  if (name === "hero") {
    const r = (scene.sigma ?? 0) * s;
    const rim: Px = [x + away * 1.45 * r, y + 0.6 * r];
    const seen = clamp(bloom * 2 - 1, 0, 1) * layers.cloud;
    brush.name("what it has", rim, [away * 12, 28], GPS, seen);
    if (isTouched) {
      brush.name("you", above(brush, me, 3.3), [-away * 14, -12], DARK, 1);
    }
  }
  const r = RING * s;
  const side: Px = [x + away * 0.8 * r, y - 0.6 * FLAT * r];
  brush.name("accuracy", side, [away * 10, -18], GPS, layers.ring);
}

function nameTracks(brush: Brush, story: Story): void {
  const { view } = brush;
  const { name, t, foot, pose, layers } = story;
  const o = pose.shift;
  const ahead = pose.turn - Math.PI / 2;
  const off = (a: number, r: number) =>
    view.at(V(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r));
  if (foot.length > 3) {
    nameWalk(brush, story);
  }
  if (name === "frames") {
    brush.name("local frame", view.at(o), [-10, 40], LIGHT, layers.frame);
  }
  if (name === "still" && story.walked < 2) {
    const tip = off(ahead, 5);
    const dx = tip[0] < view.at(o)[0] ? -10 : 10;
    brush.name("this way?", tip, [dx, -14], LIGHT, layers.fan);
  }
  const told = clamp(t - 2, 0, 1) * layers.shift;
  const between = view.at(mixV(oddPlace(story), o, 0.35));
  brush.name("a translation", between, [0, 30], DARK, told);
  brush.name("a heading", off(ahead + 0.6, 5.3), [8, -26], DARK, told);
}

function nameWalk(brush: Brush, story: Story): void {
  const { view } = brush;
  const { scene, t, foot, me, pose, layers } = story;
  // A short track has no room for a name.
  const long = clamp((foot.length - 10) / 8, 0, 1) * layers.phone;
  const walk = [...foot, me];
  const on = (k: number) => {
    const q = item(walk, Math.floor(walk.length * k));
    return view.at(toPark(story.toLocal(q), pose), 0.3);
  };
  if (!scene.odd) {
    brush.name("phone track", on(0.45), [-8, 34], LIGHT, long);
    return;
  }
  // Once the frames agree, the name of the track goes to its other side.
  const { slide = false } = scene;
  const hasSlid = slide && t > 2;
  const track = on(hasSlid ? 0.4 : 0.8);
  const by: Px = hasSlid ? [-16, 32] : [14, -16];
  const seen = slide ? Math.min(1, Math.abs(t - 2)) : 1;
  brush.name("the phone's track", track, by, LIGHT, long * seen);
  const step = view.at(item(foot, Math.floor(foot.length * 0.5)));
  const left = slide ? clamp(2.4 - t, 0, 1) : 1;
  brush.name("the real steps", step, [-12, 32], DARK, long * left);
}

/** The name goes to the reading that sticks out to the right. */
function nameReadings(brush: Brush, { name, readings, layers }: Story): void {
  if (readings.length <= 5 || layers.gps <= 0.02) {
    return;
  }
  const far = readings
    .filter((q) => q.age > 0.4)
    .reduce((a, b) => (b.x + b.y > a.x + a.y ? b : a), item(readings, 0));
  const isWalk = name === "walk";
  const p = isWalk ? brush.view.at(far) : above(brush, far, 1.5);
  brush.name("GPS readings", p, [8, isWalk ? 34 : -22], GPS, layers.gps);
}

function nameMiddle(brush: Brush, { few, stray, layers }: Story): void {
  const { view } = brush;
  const { mean, median } = middleOf(few);
  const alpha = layers.mean;
  brush.name("the true spot", view.at(FEW_AT), [26, 34], DARK, alpha);
  const [x, y] = view.at(stray);
  const under: Px = [x, y + 2.1 * FLAT * view.lens.s];
  const dx = x > view.free.x + view.free.w / 2 ? -10 : 0;
  brush.name("drag the stray reading", under, [dx, 26], GPS, alpha);
  brush.name("mean", above(brush, mean, 2.1), [-8, -22], DARK, alpha);
  brush.name("median", above(brush, median, 1.8), [16, -8], LIGHT, alpha);
}

function nameDistance(
  brush: Brush,
  { me, label, shown, layers }: Story,
  away: number,
): void {
  const { view } = brush;
  const d = dist(me, label);
  const to = Math.atan2(label.y - me.y, label.x - me.x);
  const isAhead = Math.abs(wrap(to - me.a)) < 1.75;
  if (d > 3) {
    const words = `${Math.round(d)} m ${isAhead ? "ahead" : "behind you"}`;
    const half = view.at(mixV(me, label, 0.5));
    const size = view.isWide ? 30 : 23;
    brush.name(words, half, [14, 58], DARK, layers.ahead, size);
  }
  const head = above(brush, shown, TALL * KZ + 0.5);
  const seen = layers.ahead * layers.dot;
  brush.name("you are here, exactly", head, [away * 8, -20], GPS, seen);
}
