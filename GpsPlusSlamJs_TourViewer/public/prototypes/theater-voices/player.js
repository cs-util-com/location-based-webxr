// Plays a sentence round and round, and exchanges its sound without losing
// the place in it.

/** Silence between two rounds. */
const REST_S = 0.45;
const FADE_S = 0.025;
const SOON_S = 0.012;

export function createPlayer(context) {
  const out = context.createGain();
  out.connect(context.destination);
  let buffer = null;
  let span = { from: 0, to: 1 };
  let playing = null;
  let restAt = 0;

  /** The place in the loop at the context's time `t`. */
  const placeAt = (t) => {
    if (!playing) return restAt;
    const length = span.to - span.from;
    const gone = playing.place - span.from + Math.max(0, t - playing.since);
    return span.from + (gone % length);
  };

  function fadeOut(old, when) {
    old.gain.gain.cancelScheduledValues(when);
    old.gain.gain.setValueAtTime(1, when);
    old.gain.gain.linearRampToValueAtTime(0, when + FADE_S);
    old.source.stop(when + FADE_S);
  }

  function start(when, place) {
    const source = new AudioBufferSourceNode(context, { buffer, loop: true, loopStart: span.from, loopEnd: span.to });
    const gain = new GainNode(context, { gain: 0 });
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(1, when + FADE_S);
    source.connect(gain).connect(out);
    source.start(when, place);
    playing = { source, gain, since: when, place };
  }

  const player = {
    get playing() {
      return playing !== null;
    },
    /** Seconds into the recording. */
    get place() {
      return placeAt(context.currentTime);
    },
    /** How much of the round is over, 0 to 1. */
    get round() {
      return (player.place - span.from) / (span.to - span.from);
    },
    /** A buffer for `use`, with the rest at its end. */
    hold(samples, rate) {
      const made = context.createBuffer(1, samples.length + Math.round(REST_S * rate), rate);
      made.copyToChannel(samples, 0);
      return made;
    },
    /** Begins a new sentence: its first word to its last, in seconds. */
    begin(next, from, to) {
      if (playing) fadeOut(playing, context.currentTime + SOON_S);
      playing = null;
      buffer = next;
      span = { from, to: Math.min(next.duration, to + REST_S) };
      restAt = from;
    },
    /** Exchanges the sound at the same moment of the sentence. */
    use(next) {
      if (next === buffer) return;
      buffer = next;
      if (!playing) return;
      const when = context.currentTime + SOON_S;
      const place = placeAt(when);
      fadeOut(playing, when);
      start(when, place);
    },
    async play() {
      if (playing || !buffer) return;
      if (context.state !== "running") await context.resume();
      if (!playing) start(context.currentTime + SOON_S, restAt);
    },
    pause() {
      if (!playing) return;
      restAt = placeAt(context.currentTime);
      fadeOut(playing, context.currentTime + SOON_S);
      playing = null;
    },
  };
  return player;
}
