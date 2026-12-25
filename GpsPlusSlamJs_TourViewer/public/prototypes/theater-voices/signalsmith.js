// Signalsmith Stretch (MIT, vendor/) without its audio node. The file hands its
// engine only to an audio worklet, so it is loaded with stand-ins for the
// worklet's names, and the engine is then driven directly: a whole recording
// in one go, in a worker, timed like the other methods.

const BLOCK = 2048;

async function open() {
  const names = ["AudioWorkletProcessor", "registerProcessor", "sampleRate"];
  const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const stand = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  let Processor;
  let ready;
  const isReady = new Promise((resolve) => (ready = resolve));
  stand("AudioWorkletProcessor", class {
    port = { onmessage: null, postMessage: ready };
  });
  stand("registerProcessor", (_name, made) => (Processor = made));
  stand("sampleRate", 48000);
  try {
    await import("./vendor/SignalsmithStretch.mjs");
    const processor = new Processor({ numberOfOutputs: 1, outputChannelCount: [1] });
    await isReady;
    return processor.wasmModule;
  } finally {
    names.forEach((name, i) => {
      if (before[i]) Object.defineProperty(globalThis, name, before[i]);
      else delete globalThis[name];
    });
  }
}

let opened = null;

/**
 * @param {number} pitch semitones
 * @param {number} size semitones on the resonances, apart from the pitch
 * @param {number} voiceHz the voice's usual pitch; 0 lets the engine guess.
 *   The engine smooths over about twice of it when it looks for the resonances.
 * @returns {Promise<Float32Array>} as long as `x`
 */
export async function stretchVoice(x, rate, pitch, size, voiceHz) {
  opened ??= open().catch((error) => {
    opened = null;
    throw error;
  });
  const engine = await opened;
  engine._presetDefault(1, rate);
  engine._reset();
  engine._setTransposeSemitones(pitch, 8000 / rate);
  engine._setFormantSemitones(size, 1);
  engine._setFormantBase(voiceHz / rate);
  const input = engine._setBuffers(1, BLOCK);
  const output = input + BLOCK * 4;
  const late = engine._inputLatency() + engine._outputLatency();
  const result = new Float32Array(x.length);
  for (let at = 0; at < x.length + late; at += BLOCK) {
    const block = new Float32Array(BLOCK);
    if (at < x.length) block.set(x.subarray(at, at + BLOCK));
    engine.HEAP8.set(new Uint8Array(block.buffer), input);
    engine._process(BLOCK, BLOCK);
    const made = new Float32Array(engine.HEAP8.buffer, output, BLOCK);
    const from = Math.max(0, late - at);
    if (from < BLOCK) result.set(made.subarray(from, Math.min(BLOCK, from + result.length - (at + from - late))), at + from - late);
  }
  return result;
}
