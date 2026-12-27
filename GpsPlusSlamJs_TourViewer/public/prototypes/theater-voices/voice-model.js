// The choices of the page as plain data: ready voices, sliders and what they
// do to each other. No sound and no page in here.

/** Semitones for `pitch` and `size`; a size above 0 is a smaller throat. */
export const RANGES = Object.freeze({
  pitch: { min: -8, max: 12, step: 0.5 },
  size: { min: -6, max: 7, step: 0.5 },
  rough: { min: 0, max: 1, step: 0.05 },
});
/** How far Size goes along with Pitch. */
const ALONG = 0.5;

export const READY = Object.freeze([
  { id: "mine", name: "My voice", pitch: 0, size: 0, rough: 0, tremble: 0 },
  { id: "high", name: "Small and high", pitch: 6, size: 3, rough: 0, tremble: 0 },
  { id: "tiny", name: "Tiny squeak", pitch: 10, size: 5, rough: 0, tremble: 0 },
  { id: "big", name: "Big and deep", pitch: -5, size: -4, rough: 0, tremble: 0 },
  { id: "rough", name: "Rough", pitch: -2, size: -1.5, rough: 0.65, tremble: 0 },
  { id: "old", name: "Old", pitch: 1, size: 0, rough: 0.2, tremble: 0.7 },
]);

/** The two voices of the listening test. */
export const TEST_VOICES = Object.freeze({
  squirrel: { name: "Squirrel", pitch: 10, size: 5, rough: 0, tremble: 0 },
  boar: { name: "Boar", pitch: -5, size: -4, rough: 0, tremble: 0 },
});

const within = (key, v) => Math.min(RANGES[key].max, Math.max(RANGES[key].min, v));
const sound = ({ pitch, size, rough, tremble }) => ({ pitch, size, rough, tremble });

/** `lean`: what Size has beyond its part of Pitch, kept while it goes along.
 *  `own`: the person's last mix, kept while ready voices are tried. */
export function startVoice() {
  return { id: "mine", ...sound(READY[0]), follows: true, lean: 0, own: null };
}

/** A ready voice, or the person's own mix for the id "own". */
export function pick(voice, id) {
  if (id === "own") return voice.own ? { ...voice, id, ...voice.own } : voice;
  const ready = sound(READY.find((r) => r.id === id));
  return { ...voice, id, ...ready, follows: true, lean: ready.size - ALONG * ready.pitch };
}

function mixed(voice, change) {
  const next = { ...voice, ...change, id: "own" };
  return { ...next, own: { ...sound(next), follows: next.follows, lean: next.lean } };
}

export function setPitch(voice, value) {
  const pitch = within("pitch", value);
  return mixed(voice, voice.follows ? { pitch, size: within("size", ALONG * pitch + voice.lean) } : { pitch });
}

export function setSize(voice, value) {
  return mixed(voice, { size: within("size", value), follows: false });
}

export function setRough(voice, value) {
  return mixed(voice, { rough: within("rough", value) });
}

/** Lets Size go along with Pitch again, from its usual place. */
export function follow(voice) {
  return mixed(voice, { size: within("size", ALONG * voice.pitch), follows: true, lean: 0 });
}

const SCALES = {
  pitch: [
    [-6, "very deep"],
    [-3, "deep"],
    [-0.5, "a little deeper"],
    [0.5, "as you speak"],
    [4, "a little higher"],
    [8, "high"],
    [Infinity, "squeaky"],
  ],
  size: [
    [-4.5, "giant"],
    [-2, "big"],
    [-0.5, "a little bigger"],
    [0.5, "your size"],
    [2.5, "a little smaller"],
    [5, "child"],
    [Infinity, "small animal"],
  ],
  rough: [
    [0.05, "smooth"],
    [0.35, "a little hoarse"],
    [0.7, "rough"],
    [Infinity, "growling"],
  ],
};

/** What a slider's place means, in words. */
export function words(key, value) {
  return SCALES[key].find(([below]) => value < below || (value === 0 && below === 0.5))[1];
}
