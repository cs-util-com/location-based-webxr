// Where in an own turn the voice lies: from the first word to the last one.
// The wait before and after is a pause of the scene. The page learns this only
// after the tap, so it can look at the whole turn at once. Pure; seconds, dB.

export const SPAN = Object.freeze({
  /** A voice is so much louder than the room. */
  marginDb: 8,
  /** Below this nothing is a voice, however quiet the room. */
  leastDb: -58,
  /** Kept around the voice, so that its first and last sound are whole. */
  beforeS: 0.15,
  afterS: 0.2,
  /** The finger is on the glass before the page hears of the tap: nothing
   *  from here on is taken. */
  tapLeadS: 0.06,
  /** A sound that begins so late before the tap, after quiet, is the finger. */
  tapS: 0.2,
});

/** Shorter gaps are none: a value or two between two sounds. */
const JOIN_S = 0.05;
/** So much quiet has to be before the sound of the finger. */
const BEFORE_TAP_S = 0.08;
/** Shorter than this and alone for so long: a knock and no word. */
const KNOCK = { longS: 0.1, aloneS: 0.3 };
/** The voice before sounds on for so long into the own turn. */
const ECHO_S = 0.3;

/** Stretches of loud values, `{ fromS, toS }`. */
function soundsIn(frames, leastDb, stepS) {
  const sounds = [];
  for (const { t, db } of frames) {
    if (db <= leastDb) continue;
    const last = sounds.at(-1);
    if (last && t - stepS - last.toS < JOIN_S) last.toS = t;
    else sounds.push({ fromS: t - stepS, toS: t });
  }
  return sounds;
}

const isKnock = (sound, neighbour) =>
  sound.toS - sound.fromS < KNOCK.longS &&
  (!neighbour || Math.max(sound.fromS, neighbour.fromS) - Math.min(sound.toS, neighbour.toS) > KNOCK.aloneS);

/**
 * @param {{ t: number, db: number }[]} frames loudness; `t` is the end of each
 *   piece of sound
 * @param {{ beganS: number, tapS: number, roomDb: number|null,
 *   isAfterVoice?: boolean, stepS?: number }} turn `isAfterVoice`: the speaker
 *   played until just before it
 * @returns {{ fromS: number, toS: number } | null} null where no voice was
 */
export function voiceSpan(frames, { beganS, tapS, roomDb, isAfterVoice = false, stepS = 0.02 }, options = {}) {
  const { marginDb, leastDb, beforeS, afterS, tapLeadS, tapS: fingerS } = { ...SPAN, ...options };
  const own = frames.filter(({ t }) => t > beganS && t <= tapS);
  const sounds = soundsIn(own, Math.max(leastDb, (roomDb ?? leastDb) + marginDb), stepS);
  let endS = tapS - tapLeadS;

  const finger = sounds.at(-1);
  const before = sounds.at(-2)?.toS ?? -Infinity;
  if (finger && finger.fromS >= tapS - fingerS && finger.fromS - before >= BEFORE_TAP_S) {
    sounds.pop();
    // A piece of sound less: the finger may have come within it.
    endS = Math.min(endS, Math.max(before, finger.fromS - stepS));
  }
  const [first, second] = sounds;
  const isEcho = isAfterVoice && first && first.fromS < beganS + JOIN_S && first.toS < beganS + ECHO_S;
  if (isEcho && !(second && second.fromS - first.toS < BEFORE_TAP_S)) sounds.shift();
  while (sounds.length && isKnock(sounds[0], sounds[1])) sounds.shift();
  while (sounds.length && isKnock(sounds.at(-1), sounds.at(-2))) sounds.pop();
  if (!sounds.length) return null;
  const fromS = Math.max(beganS, sounds[0].fromS - beforeS);
  return { fromS, toS: Math.max(fromS, Math.min(endS, sounds.at(-1).toS + afterS)) };
}
