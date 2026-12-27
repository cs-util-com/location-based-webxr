// The two made-up takes, as if a person had acted them with the phone: where
// the figure's feet are, where its head looks, and how loud the voice is.
// Seconds, metres, radians; yaw 0 looks along -Z, a positive pitch looks up.

export const LENGTH_S = 20;

/** Who is on stage. `sizeM` is the figure's height. */
export const FIGURES = Object.freeze({
  squirrel: Object.freeze({ name: "Squirrel", the: "the squirrel", sizeM: 0.46, colour: "#d08243" }),
  king: Object.freeze({ name: "King", the: "the king", sizeM: 1.6, colour: "#c8374a" }),
});

/** What is said, and when. It also tells where the squirrel should be. */
export const LINES = Object.freeze([
  { who: "squirrel", from: 0.6, to: 3.2, text: "Psst! Down here, your Majesty." },
  { who: "king", from: 3.5, to: 5.4, text: "Who said that?" },
  { who: "squirrel", from: 7, to: 9.8, text: "Me. In the middle of your table." },
  { who: "king", from: 10.1, to: 12.2, text: "Get off my table at once!" },
  { who: "squirrel", from: 14.4, to: 16.6, text: "Fine. I will take the chair." },
  { who: "king", from: 17, to: 19, text: "That chair is mine, too!" },
]);

export const lineAt = (t) => LINES.find((line) => line.from <= t && t < line.to) ?? null;

const smooth = (t, from, to) => {
  const u = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return u * u * (3 - 2 * u);
};
const mix = (a, b, w) => a + (b - a) * w;
const wave = (t, hz, phase = 0) => Math.sin(2 * Math.PI * hz * t + phase);

/** Loudness 0 to 1: about four syllables a second while the line lasts. */
export function levelOf(who, t) {
  const line = lineAt(t);
  if (line?.who !== who) return 0;
  const edge = Math.min(1, (t - line.from) * 8, (line.to - t) * 8);
  return edge * Math.abs(wave(t, 2.1, line.from)) * (0.72 + 0.28 * wave(t, 0.9, 2));
}

/** A dash of small hops between two moments: how high the feet are. */
function dash(t, from, to, hops, heightM) {
  if (t <= from || t >= to) return 0;
  return heightM * Math.abs(Math.sin((Math.PI * hops * (t - from)) / (to - from)));
}

/** The squirrel: over the floor to the table's front, a bit along it, and
 *  that is all the acting person managed with the phone in the hand. */
function squirrel(t) {
  const go = smooth(t, 4.5, 6.4);
  const on = smooth(t, 12.4, 13.8);
  const talk = levelOf("squirrel", t);
  return {
    // The hand is never quite still.
    x: mix(-0.5, -0.24, go) + 0.42 * on + 0.007 * wave(t, 0.23) + 0.004 * wave(t, 0.41, 1),
    y: 0,
    z: mix(1.05, 0.56, go) + 0.05 * on + 0.006 * wave(t, 0.31, 2),
    yaw: mix(2.35, 1.95, go) + 1.9 * smooth(t, 12, 12.6) - 1.7 * smooth(t, 13.8, 14.4) + 0.16 * wave(t, 0.42) + 0.1 * wave(t, 0.9, 1),
    pitch: 0.16 + 0.12 * wave(t, 0.55, 1) + 0.16 * talk,
    roll: 0.07 * wave(t, 0.37, 2),
    rise: dash(t, 4.5, 6.4, 5, 0.09) + dash(t, 12.4, 13.8, 3, 0.07) + 0.012 * talk,
  };
}

/** The king stands, steps from foot to foot and looks for the voice. */
function king(t) {
  const talk = levelOf("king", t);
  const sees = smooth(t, 5.4, 6.4);
  return {
    x: -0.94 + 0.02 * wave(t, 0.13),
    y: 0,
    z: 0.02 + 0.015 * wave(t, 0.17, 1),
    yaw: Math.PI + mix(0.2 + 0.5 * wave(t, 0.22) * (1 - sees), 0.95, sees) + 0.05 * wave(t, 0.5),
    pitch: -0.12 * sees + 0.1 * talk + 0.03 * wave(t, 0.4),
    roll: 0.03 * wave(t, 0.29),
    rise: 0.012 * wave(t, 0.8) * talk,
  };
}

/** What each figure did at `t`, the recording that nothing here changes. */
export const RECORDED = Object.freeze({ squirrel, king });
