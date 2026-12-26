// How loud a recorded sound is: for a figure's mouth, and drawn as a shape.

/** Loudness (0 to about 1) of `buffer` between two of its seconds. */
export function levelIn(buffer, fromS, toS) {
  const samples = buffer.getChannelData(0);
  const from = Math.max(0, Math.floor(fromS * buffer.sampleRate));
  const to = Math.min(samples.length, Math.ceil(toS * buffer.sampleRate));
  let power = 0;
  // Every fourth sample tells enough.
  for (let i = from; i < to; i += 4) power += samples[i] ** 2;
  return to > from ? Math.sqrt((4 * power) / (to - from)) : 0;
}

/** How far a mouth is open at second `s`, 0 to 1. */
export const mouthAt = (buffer, s) => Math.min(1, 5 * levelIn(buffer, s - 0.03, s + 0.03));

/** Draws `buffer` between two of its seconds over all of `canvas`: from the
 *  lower edge up, or around the middle. */
export function drawWave(canvas, buffer, { fromS, toS, colour, isMirrored = false }) {
  const { clientWidth, clientHeight } = canvas;
  const sharp = Math.min(2, devicePixelRatio);
  canvas.width = Math.max(1, clientWidth * sharp);
  canvas.height = Math.max(1, clientHeight * sharp);
  const { width, height } = canvas;
  const step = Math.max(1, Math.round(2 * sharp));
  const n = Math.ceil(width / step);
  const at = (i) => fromS + ((toS - fromS) * i) / n;
  const levels = Array.from({ length: n }, (_, i) => levelIn(buffer, at(i), at(i + 1)));
  const most = Math.max(0.01, ...levels);
  const pen = canvas.getContext("2d");
  pen.fillStyle = colour;
  levels.forEach((level, i) => {
    const high = Math.max(sharp, (level / most) * height * (isMirrored ? 0.92 : 0.7));
    pen.fillRect(
      i * step,
      isMirrored ? (height - high) / 2 : height - high,
      Math.max(1, step - (isMirrored ? sharp : 0)),
      high,
    );
  });
}
