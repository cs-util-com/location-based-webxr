/**
 * Test-only: an audio context whose clock the test sets, and which notes what
 * was started, when and from where. It makes no sound.
 */

interface StartedSource {
  /** On the context's clock, seconds. */
  readonly when: number;
  readonly offset: number;
  readonly duration: number;
  readonly buffer: AudioBuffer | null;
  /** On the context's clock; `null` while nobody stopped it. */
  stoppedAt: number | null;
  /** How loud it leaves the graph now, or at a second of the clock: 0 where
   *  one gain on its way is. */
  readonly level: (at?: number) => number;
}

/** A parameter that is at once where it is told to go. Only what is told to
 *  happen at a second of the clock is kept, for `at`. */
const param = () => {
  const told: { to: number; when: number; isRamp: boolean }[] = [];
  const tell = (isRamp: boolean) => (to: number, when: number) => {
    self.value = to;
    told.push({ to, when, isRamp });
  };
  const self = {
    value: 0,
    setTargetAtTime: (to: number) => void (self.value = to),
    setValueAtTime: tell(false),
    linearRampToValueAtTime: tell(true),
    at(when: number): number {
      const next = told.find((one) => one.when > when);
      const last = told.filter((one) => one.when <= when).at(-1);
      if (last === undefined) return next === undefined ? self.value : 0;
      if (!next?.isRamp) return last.to;
      const part = (when - last.when) / (next.when - last.when);
      return last.to + part * (next.to - last.to);
    },
  };
  return self;
};
interface FakeNode {
  next?: FakeNode;
  readonly gain?: ReturnType<typeof param>;
}
const node = (extra: object = {}) => {
  const self = {
    connect: (next: unknown) => (Object.assign(self, { next }), next),
    disconnect: () => undefined,
    ...extra,
  };
  return self;
};
const levelFrom = (from: FakeNode, at: number): number =>
  (from.gain?.at(at) ?? 1) * (from.next ? levelFrom(from.next, at) : 1);

export class FakeAudioContext {
  static last: FakeAudioContext | null = null;
  currentTime = 10;
  state: AudioContextState = "running";
  sampleRate = 48_000;
  baseLatency = 0.01;
  outputLatency = 0;
  destination = node();
  readonly started: StartedSource[] = [];
  readonly panners: Record<"positionX" | "positionY", { value: number }>[] = [];
  /** What the next recording is decoded to; throws for one that is none. */
  decode: (bytes: ArrayBuffer) => { samples: Float32Array; rate: number } =
    () => ({ samples: new Float32Array(480).fill(0.5), rate: 100 });

  constructor() {
    FakeAudioContext.last = this;
  }
  resume(): Promise<void> {
    this.state = "running";
    return Promise.resolve();
  }
  suspend(): Promise<void> {
    this.state = "suspended";
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.state = "closed";
    return Promise.resolve();
  }
  async decodeAudioData(bytes: ArrayBuffer): Promise<AudioBuffer> {
    await Promise.resolve();
    return bufferOf(this.decode(bytes));
  }
  createBuffer(_channels: number, length: number, rate: number): AudioBuffer {
    return bufferOf({ samples: new Float32Array(length), rate });
  }
  createGain = () => node({ gain: param() });
  createWaveShaper = () => node({ curve: null });
  createStereoPanner = () => node({ pan: param() });
  createBiquadFilter = () => node({ type: "", frequency: param(), Q: param() });
  createPanner = () => {
    const panner = node({
      positionX: param(),
      positionY: param(),
      positionZ: param(),
    }) as unknown as FakeAudioContext["panners"][number];
    this.panners.push(panner);
    return panner;
  };
  createBufferSource = () => {
    const { started } = this;
    const now = (): number => this.currentTime;
    let own: StartedSource | null = null;
    const source = node({
      buffer: null as AudioBuffer | null,
      start(when: number, offset: number, duration: number) {
        const { buffer } = source as unknown as StartedSource;
        const level = (at = now()): number => levelFrom(source as FakeNode, at);
        own = { when, offset, duration, buffer, stoppedAt: null, level };
        started.push(own);
      },
      stop: (at?: number) => {
        if (own) own.stoppedAt ??= at ?? this.currentTime;
      },
    });
    return source;
  };
}

/** `samples` as decoded sound. */
export const bufferOf = ({
  samples,
  rate,
}: {
  samples: Float32Array;
  rate: number;
}): AudioBuffer =>
  ({
    duration: samples.length / rate,
    sampleRate: rate,
    length: samples.length,
    numberOfChannels: 1,
    getChannelData: () => samples,
    copyToChannel: (from: Float32Array) => samples.set(from),
  }) as unknown as AudioBuffer;
