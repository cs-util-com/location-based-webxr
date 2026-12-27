// Plays the lanes together. The sound's clock is the scene's clock.

/** Begins and ends this softly, so that neither is a click, seconds. */
const SOFT_S = 0.02;
const SOON_S = 0.05;
/** Left and right on the stage, as far as the voices are apart. */
const SIDES = [-0.35, 0.35, 0];

export function createPlayer() {
  let context = null;
  let now = null;
  /** The lanes whose voice is silent. */
  const muted = new Set();

  function open() {
    context ??= new AudioContext();
    // A phone stops the sound for a call; it is asked again at every play.
    if (context.state !== "running") void context.resume();
    return context;
  }
  function stop() {
    if (!now) return;
    const { out, sources } = now;
    now = null;
    out.gain.setTargetAtTime(0, context.currentTime, SOFT_S / 3);
    // A source that is only cut off goes on and holds its sound.
    for (const source of sources) source.stop(context.currentTime + 0.2);
    setTimeout(() => out.disconnect(), 200);
  }
  return {
    open,
    stop,
    /** @param {{ samples: Float32Array, rate: number }[]} lanes
     *  @returns the context's time at which `from` is played */
    play(lanes, from, to) {
      stop();
      open();
      const out = new GainNode(context, { gain: 0 });
      out.connect(context.destination);
      const at = context.currentTime + SOON_S;
      out.gain.setValueAtTime(0, at);
      out.gain.linearRampToValueAtTime(1, at + SOFT_S);
      out.gain.setValueAtTime(1, Math.max(at + SOFT_S, at + to - from - SOFT_S));
      out.gain.linearRampToValueAtTime(0, at + to - from);
      const sources = [];
      const voices = lanes.map((_, i) => new GainNode(context, { gain: muted.has(i) ? 0 : 1 }));
      lanes.forEach(({ samples, rate }, i) => {
        const buffer = context.createBuffer(1, Math.max(1, samples.length), rate);
        buffer.copyToChannel(samples, 0);
        const source = new AudioBufferSourceNode(context, { buffer });
        source.connect(new StereoPannerNode(context, { pan: lanes.length > 1 ? SIDES[i % 3] : 0 })).connect(voices[i]).connect(out);
        if (from >= buffer.duration) return;
        source.start(at, from, to - from);
        sources.push(source);
      });
      now = { out, voices, sources, at, from, to };
      return at;
    },
    /** Silences lane `i`, or lets it be heard again, also while it plays. */
    mute(i, isMuted) {
      if (isMuted) muted.add(i);
      else muted.delete(i);
      now?.voices[i]?.gain.setTargetAtTime(isMuted ? 0 : 1, context.currentTime, SOFT_S);
    },
    /** The second that is heard now, or null while nothing plays. */
    headS() {
      if (!now) return null;
      const late = context.outputLatency || 0;
      const t = now.from + Math.max(0, context.currentTime - now.at - late);
      return Math.min(now.to, t);
    },
    endS: () => now?.to ?? null,
  };
}
