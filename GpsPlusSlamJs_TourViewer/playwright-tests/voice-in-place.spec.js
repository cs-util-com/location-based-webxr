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
 * The browser keeps the data per sample rate and only while something uses it:
 * the live graph runs at the rate of the renderings and stays until `heard`
 * closes it.
 *
 * @param {import("@playwright/test").Page} page
 */
async function directionsLoaded(page) {
  const rates = await page.evaluate(async () => {
    const sinkId = { type: "none" };
    const usual = new AudioContext({ sinkId });
    const own = usual.sampleRate;
    await usual.close();
    const context = new AudioContext({ sinkId, sampleRate: 48_000 });
    window.directions = context;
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
    return { own, used: context.sampleRate };
  });
  console.log(`sample rate: ${rates.own} by default, ${rates.used} used`);
  expect(rates.used).toBe(48_000);
}

/**
 * A second of each sound, heard through each setting by ears around a speaker
 * at the origin who speaks along -z.
 *
 * @param {import("@playwright/test").Page} page
 * @param {string[]} names - of `sounds` below
 * @param {string[]} places - of `ears` below
 */
async function heard(page, names, places) {
  await page.goto("/voice-in-place.html");
  await directionsLoaded(page);
  return page.evaluate(
    async ({ names, places }) => {
      const folder = "/src/checks/voice-in-place/";
      const { placeOf, playVoice } = await import(`${folder}voice-sound.ts`);
      const { SOUND_SETTINGS } = await import(`${folder}hearing.ts`);
      const RATE = 48_000;
      /** @param {(noise: number, i: number) => number} at */
      const make = (at) => {
        let seed = 7;
        return Float32Array.from({ length: RATE }, (_, i) => {
          seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) | 0;
          return at(seed / 2 ** 31, i);
        });
      };
      /** The part of the noise below a cutoff that grows with `share`. */
      const lowPart = (share) => {
        let low = 0;
        return (noise) => (low += share * (noise - low));
      };
      /** An "a": 120 pulses a second through three resonances. */
      const vowel = () => {
        const rings = [
          [700, 90, 1],
          [1200, 110, 0.6],
          [2600, 160, 0.3],
        ].map(([hz, widthHz, part]) => {
          const r = Math.exp((-Math.PI * widthHz) / RATE);
          const turn = 2 * r * Math.cos((2 * Math.PI * hz) / RATE);
          let [y1, y2] = [0, 0];
          return (x) => {
            [y1, y2] = [x + turn * y1 - r * r * y2, y1];
            return part * y1;
          };
        });
        return make((_, i) => {
          const pulse = i % (RATE / 120) === 0 ? 1 : 0;
          return rings.reduce((sum, ring) => sum + ring(pulse), 0);
        });
      };
      const sounds = {
        low: () => make(lowPart(0.063)),
        white: () => make((noise) => noise),
        hiss: () => {
          const low = lowPart(0.41);
          return make((noise) => noise - low(noise));
        },
        clicks: () => make((noise, i) => noise * Math.exp(-(i % 4800) / 30)),
        vowel,
        // Its tops are flat: the microphone took no more.
        cutVowel: () => vowel().map((x) => Math.max(-0.5, Math.min(0.5, x))),
      };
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
        nearTurned90: pose(0, -0.5, 270),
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
      for (const name of names) {
        const sound = { samples: sounds[name](), rate: RATE };
        result[name] = {};
        for (const [letter, setting] of Object.entries(SOUND_SETTINGS)) {
          result[name][letter] = {};
          for (const where of places) {
            const context = new OfflineAudioContext(2, 0.8 * RATE, RATE);
            playVoice(
              context,
              sound,
              setting,
              placeOf(pose(0, 0, 0)),
              ears[where],
            );
            const buffer = await context.startRendering();
            const [left, right] = [0, 1].map((i) => buffer.getChannelData(i));
            result[name][letter][where] = {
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
      }
      await window.directions.close();
      return result;
    },
    { names, places },
  );
}

test("a voice is quieter and duller behind its speaker, and moves between the ears of a listener who turns @pr", async ({
  page,
}) => {
  const { a, b, c } = (
    await heard(page, ["low"], ["front", "near", "behind", "turned"])
  ).low;

  // The baseline: only quieter behind, not duller, and flat below a metre.
  expect(a.front.level - a.behind.level).toBeGreaterThan(9);
  expect(Math.abs(a.front.bright - a.behind.bright)).toBeLessThan(1);
  expect(Math.abs(a.near.level - a.front.level)).toBeLessThan(0.5);

  for (const setting of [b, c]) {
    expect(setting.front.level - setting.behind.level).toBeGreaterThan(9);
    expect(setting.front.bright - setting.behind.bright).toBeGreaterThan(6);
    expect(setting.near.level - setting.front.level).toBeGreaterThan(5);
  }

  // The listener turns left by 90 degrees on the spot. In setting b the left
  // ear loses 10.5 dB, in the baseline 2: 8 leaves 2.5 dB of room and is far
  // from what the browser does by itself.
  const lost = ({ front, turned }) => front.left - turned.left;
  expect(lost(b)).toBeGreaterThan(8);
  expect(lost(a)).toBeLessThan(5);
  expect(lost(c)).toBeGreaterThan(lost(b));
});

// Louder than full scale is cut off, which sounds broken, and a recording can
// be anything: the direction filter raises high tones the most, so a bright
// sound goes over where a low one does not. The loudest spot is close by with
// one ear towards the voice: the filter raises that ear, and the panning adds
// a part of the other one. What keeps the peak down must not blur where the
// voice is. A limiter that turns both ears down together would, and only where
// it acts: so the far ear is compared at the same half metre, face to face
// against turned by 90 degrees.
test("no sound is cut off close to the listener's ears, and each still moves between them @pr", async ({
  page,
}) => {
  const sounds = ["low", "white", "hiss", "clicks", "vowel", "cutVowel"];
  const close = ["near", "nearTurned15", "nearTurned45", "nearTurned90"];
  const all = await heard(page, sounds, close);
  for (const sound of sounds) {
    for (const [setting, at] of Object.entries(all[sound])) {
      for (const where of close) {
        expect
          .soft(at[where].peak, `${sound}, setting ${setting}, ${where}`)
          .toBeLessThan(1);
      }
    }
    const { near, nearTurned90 } = all[sound].b;
    const farEar = near.left - nearTurned90.left;
    console.log(`${sound}: the far ear loses ${farEar.toFixed(2)} dB`);
    // The same limit as above, for every sound.
    expect.soft(farEar, `${sound}, far ear`).toBeGreaterThan(8);
  }
});
