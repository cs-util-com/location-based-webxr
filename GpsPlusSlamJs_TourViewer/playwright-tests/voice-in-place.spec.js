/**
 * How a recorded voice is really heard (`voice-in-place.html`), rendered by
 * the browser's own sound engine without a loudspeaker.
 *
 * Why these tests matter: the page is judged by ear on a phone, and the
 * arithmetic of `hearing.ts` alone does not tell what reaches the ears. The
 * browser's own direction filter raises and lowers tones too, and could
 * cancel what the page adds. The sound is made here: no recording of a
 * person is ever used.
 */
import { expect, test } from "@playwright/test";

/**
 * Resolves once the browser has loaded its direction data. An offline
 * rendering that starts earlier sometimes never ends, and the whole page then
 * stands still. A graph that runs live, into no device, plays the same sound
 * to both ears until the data is there.
 *
 * @param {import("@playwright/test").Page} page
 */
async function directionsLoaded(page) {
  await page.evaluate(async () => {
    const context = new AudioContext({ sinkId: { type: "none" } });
    const tone = context.createOscillator();
    const right = context.createPanner();
    right.panningModel = "HRTF";
    right.positionX.value = 1;
    const ears = context.createChannelSplitter(2);
    const meters = [0, 1].map((ear) => {
      const meter = context.createAnalyser();
      ears.connect(meter, ear);
      return meter;
    });
    tone.connect(right).connect(ears);
    tone.start();
    const now = new Float32Array(meters[0].fftSize);
    // Twice in a row, since the two meters are not read at the same moment.
    for (let differs = 0; differs < 2;) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      const [l, r] = meters.map((meter) => {
        meter.getFloatTimeDomainData(now);
        return Math.max(...now);
      });
      differs = r - l > 0.1 ? differs + 1 : 0;
    }
    await context.close();
  });
}

/**
 * A second of low-heavy noise, heard through each setting by ears around a
 * speaker at the origin who speaks along -z.
 *
 * @param {import("@playwright/test").Page} page
 */
async function heard(page) {
  await page.goto("/voice-in-place.html");
  await directionsLoaded(page);
  return page.evaluate(async () => {
    const folder = "/src/checks/voice-in-place/";
    const { placeOf, playVoice } = await import(`${folder}voice-sound.ts`);
    const { SOUND_SETTINGS } = await import(`${folder}hearing.ts`);
    const RATE = 48_000;
    const samples = new Float32Array(RATE);
    let seed = 7;
    let low = 0;
    for (let i = 0; i < RATE; i++) {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) | 0;
      low += 0.063 * (seed / 2 ** 31 - low);
      samples[i] = low;
    }
    const pose = (x, z, yawDeg) => {
      const half = (yawDeg * Math.PI) / 360;
      return {
        position: [x, 1.5, z],
        rotation: [0, Math.sin(half), 0, Math.cos(half)],
      };
    };
    const ears = {
      front: pose(0, -1, 180),
      near: pose(0, -0.5, 180),
      behind: pose(0, 1, 0),
      turned: pose(0, -1, 270),
      nearTurned15: pose(0, -0.5, 195),
      nearTurned45: pose(0, -0.5, 225),
    };
    /** Twelve decibels an octave on each side of 2 kHz. */
    const band = (channel, type) => {
      const w = (2 * Math.PI * 2000) / RATE;
      const cos = Math.cos(w);
      const alpha = Math.sin(w) / Math.SQRT2;
      const sign = type === "low" ? 1 : -1;
      const b = (1 - sign * cos) / (1 + alpha);
      let [x1, x2, y1, y2] = [0, 0, 0, 0];
      return channel.map((x) => {
        const y =
          (b / 2) * (x + 2 * sign * x1 + x2) +
          ((2 * cos) / (1 + alpha)) * y1 -
          ((1 - alpha) / (1 + alpha)) * y2;
        [x2, x1, y2, y1] = [x1, x, y1, y];
        return y;
      });
    };
    /** Decibels, without the moment in which the filters settle. */
    const db = (...channels) =>
      10 *
      Math.log10(
        channels
          .flatMap((c) => [...c.subarray(0.3 * RATE)])
          .reduce((sum, x) => sum + x * x, 0) /
          (0.5 * RATE),
      );
    const result = {};
    for (const [name, setting] of Object.entries(SOUND_SETTINGS)) {
      result[name] = {};
      for (const [where, by] of Object.entries(ears)) {
        const context = new OfflineAudioContext(2, 0.8 * RATE, RATE);
        const sound = { samples, rate: RATE };
        playVoice(context, sound, setting, placeOf(pose(0, 0, 0)), by);
        const buffer = await context.startRendering();
        const [left, right] = [0, 1].map((i) => buffer.getChannelData(i));
        result[name][where] = {
          level: db(left, right),
          bright:
            db(band(left, "high"), band(right, "high")) -
            db(band(left, "low"), band(right, "low")),
          left: db(left),
          right: db(right),
          peak: [...left, ...right].reduce((m, x) => Math.max(m, x, -x), 0),
        };
      }
    }
    return result;
  });
}

test("a voice is quieter and duller behind its speaker, and moves between the ears of a listener who turns @pr", async ({
  page,
}) => {
  const { a, b, c } = await heard(page);

  // The baseline: only quieter behind, not duller, and flat below a metre.
  expect(a.front.level - a.behind.level).toBeGreaterThan(9);
  expect(Math.abs(a.front.bright - a.behind.bright)).toBeLessThan(1);
  expect(Math.abs(a.near.level - a.front.level)).toBeLessThan(0.5);

  for (const setting of [b, c]) {
    expect(setting.front.level - setting.behind.level).toBeGreaterThan(9);
    expect(setting.front.bright - setting.behind.bright).toBeGreaterThan(6);
    expect(setting.near.level - setting.front.level).toBeGreaterThan(5);
  }

  // Louder than full scale is cut off, which sounds broken. The loudest spot
  // is close by with one ear towards the voice: the direction filter raises
  // that ear, and the panning adds a part of the other one.
  for (const { near, nearTurned15, nearTurned45 } of [a, b, c]) {
    expect(near.peak).toBeLessThan(1);
    expect(nearTurned15.peak).toBeLessThan(1);
    expect(nearTurned45.peak).toBeLessThan(1);
  }

  // The listener turns left by 90 degrees on the spot. In setting b the left
  // ear loses 10.5 dB, in the baseline 2: 8 leaves 2.5 dB of room and is far
  // from what the browser does by itself.
  const lost = ({ front, turned }) => front.left - turned.left;
  expect(lost(b)).toBeGreaterThan(8);
  expect(lost(a)).toBeLessThan(5);
  expect(lost(c)).toBeGreaterThan(lost(b));
});
