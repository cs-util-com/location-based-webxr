// Sound at 4 bits a sample (IMA ADPCM, one unbroken stream): a quarter of
// plain 16 bit sound, and nothing is shifted in time, so the borders of the
// speech are known to the sample. The page and the tests read the same file.

const STEPS = Array.from({ length: 89 }, (_, i) => Math.min(32767, Math.round(7 * 1.1 ** i)));
const NEXT = [-1, -1, -1, -1, 2, 4, 6, 8];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** One code, read: moves `s` (`{ value, index }`) on and gives the sample. */
function step(s, code) {
  const size = STEPS[s.index];
  const by = (size * (2 * (code & 7) + 1)) / 8;
  s.value = clamp(s.value + (code & 8 ? -by : by), -32768, 32767);
  s.index = clamp(s.index + NEXT[code & 7], 0, STEPS.length - 1);
  return s.value / 32768;
}

/** @param {Uint8Array} bytes @returns {Float32Array} two samples a byte */
export function decode(bytes) {
  const s = { value: 0, index: 0 };
  const samples = new Float32Array(bytes.length * 2);
  bytes.forEach((byte, i) => {
    samples[2 * i] = step(s, byte & 15);
    samples[2 * i + 1] = step(s, byte >> 4);
  });
  return samples;
}

/** @param {Float32Array} samples -1 to 1 @returns {Uint8Array} */
export function encode(samples) {
  const s = { value: 0, index: 0 };
  const bytes = new Uint8Array(Math.ceil(samples.length / 2));
  for (let n = 0; n < bytes.length * 2; n++) {
    const off = (samples[n] ?? 0) * 32768 - s.value;
    const code = Math.min(7, Math.floor((4 * Math.abs(off)) / STEPS[s.index])) | (off < 0 ? 8 : 0);
    step(s, code);
    bytes[n >> 1] |= n % 2 ? code << 4 : code;
  }
  return bytes;
}
