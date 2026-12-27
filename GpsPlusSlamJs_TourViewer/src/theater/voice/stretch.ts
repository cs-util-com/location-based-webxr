/**
 * Changes the pitch and the resonances of a whole recording with Signalsmith
 * Stretch, faster than it plays and away from any audio graph.
 *
 * Sidecar: `stretch.ts.md`.
 */

import type { VoiceWay } from "./voice-settings";

/** The functions of the library's WebAssembly that are used. Frequencies are
 *  parts of the sampling rate. */
interface Engine {
  readonly HEAP8: Int8Array;
  _presetDefault(channels: number, rate: number): void;
  _reset(): void;
  _setTransposeSemitones(semitones: number, tonalityLimit: number): void;
  _setFormantSemitones(semitones: number, compensatePitch: 0 | 1): void;
  _setFormantBase(base: number): void;
  /** Gives the address of the input; the output lies behind it. */
  _setBuffers(channels: number, samples: number): number;
  _inputLatency(): number;
  _outputLatency(): number;
  _process(samplesIn: number, samplesOut: number): void;
}

/** Overtones above this are moved by a fixed distance and no longer by a
 *  factor, Hz: it keeps hiss and s from turning into a whistle. */
const TONALITY_HZ = 8000;
/** The pitch the library is told for finding the resonances, as a part of the
 *  voice's own, in each of the two ways. It smooths over about twice that, so
 *  with the voice's own pitch it smooths away the resonances themselves. */
const FORMANT_BASE: Readonly<Record<VoiceWay, number>> = { A: 1, B: 0.5 };
/** Samples handed over at a time. */
const BLOCK = 2048;
/** Blocks between two questions whether to go on: 2.7 s of sound at 48 kHz. */
const BLOCKS_PER_TURN = 64;
const BYTES = Float32Array.BYTES_PER_ELEMENT;

/**
 * The library hands its engine only to an audio worklet. So it is loaded with
 * stand-ins for the names it looks for there, which are gone again when this
 * settles, and the engine is taken from the processor it registers.
 */
async function openEngine(): Promise<Engine> {
  type Processor = new (options: object) => { readonly wasmModule: Engine };
  let made: Processor | undefined;
  let ready: (value?: unknown) => void;
  const isReady = new Promise((resolve) => (ready = resolve));
  const standIns: Record<string, unknown> = {
    AudioWorkletProcessor: class {
      port = { onmessage: null, postMessage: () => ready() };
    },
    registerProcessor: (_name: string, processor: Processor) => {
      made = processor;
    },
    sampleRate: 48000,
  };
  const names = Object.keys(standIns);
  const before = names.map((name) =>
    Object.getOwnPropertyDescriptor(globalThis, name),
  );
  for (const name of names) {
    Object.defineProperty(globalThis, name, {
      value: standIns[name],
      configurable: true,
    });
  }
  try {
    await import("signalsmith-stretch");
    if (made === undefined) throw new Error("the voice library has no engine");
    const processor = new made({ numberOfOutputs: 1, outputChannelCount: [1] });
    await isReady;
    return processor.wasmModule;
  } finally {
    names.forEach((name, i) => {
      const was = before[i];
      if (was) Object.defineProperty(globalThis, name, was);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
}

export interface Shift {
  /** Semitones. */
  readonly pitch: number;
  /** Semitones on the resonances, apart from the pitch; above 0 is a smaller
   *  body. */
  readonly size: number;
  /** `B` unless given. */
  readonly way?: VoiceWay;
}

/** Asked now and then; `false` ends the work. */
export type GoOn = () => Promise<boolean>;

async function run(
  engine: Engine,
  x: Float32Array,
  rate: number,
  { pitch, size, way = "B" }: Shift,
  voiceHz: number,
  goOn: GoOn,
): Promise<Float32Array | null> {
  engine._presetDefault(1, rate);
  engine._reset();
  engine._setTransposeSemitones(pitch, TONALITY_HZ / rate);
  engine._setFormantSemitones(size, 1);
  engine._setFormantBase((FORMANT_BASE[way] * voiceHz) / rate);
  const input = engine._setBuffers(1, BLOCK);
  const output = input + BLOCK * BYTES;
  const late = engine._inputLatency() + engine._outputLatency();
  const result = new Float32Array(x.length);
  const block = new Float32Array(BLOCK);
  for (let i = 0, at = -late; at < x.length; i++, at += BLOCK) {
    if (i % BLOCKS_PER_TURN === BLOCKS_PER_TURN - 1 && !(await goOn())) {
      return null;
    }
    block.fill(0);
    block.set(x.subarray(i * BLOCK, (i + 1) * BLOCK));
    // The memory is asked for anew each time: it moves when it grows.
    new Float32Array(engine.HEAP8.buffer, input, BLOCK).set(block);
    engine._process(BLOCK, BLOCK);
    // What comes out now belongs to `at` in the recording.
    const from = Math.max(0, -at);
    const to = Math.min(BLOCK, x.length - at);
    if (from >= to) continue;
    const made = new Float32Array(engine.HEAP8.buffer, output, BLOCK);
    result.set(made.subarray(from, to), at + from);
  }
  return result;
}

let opened: Promise<Engine> | null = null;
let last: Promise<unknown> = Promise.resolve();

/**
 * `x` with another pitch and size: as long as it, nothing earlier or later.
 * `voiceHz` is the voice's usual pitch; 0 lets the library guess. `null` when
 * `goOn` said no. Rejects when the library cannot be loaded; the next call
 * tries again. There is one engine: calls wait for each other.
 */
export function stretchVoice(
  x: Float32Array,
  rate: number,
  shift: Shift,
  voiceHz: number,
  goOn: GoOn = () => Promise.resolve(true),
): Promise<Float32Array | null> {
  const mine = last.then(async () => {
    opened ??= openEngine();
    let engine: Engine;
    try {
      engine = await opened;
    } catch (error) {
      opened = null;
      throw error;
    }
    return run(engine, x, rate, shift, voiceHz, goOn);
  });
  last = mine.catch(() => undefined);
  return mine;
}
