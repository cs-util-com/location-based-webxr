// Writes the sample station tour (owner decision S-D9, 2026-10-05) to
// public/samples/marienplatz-tour.zip: three stations at Marienplatz in
// Munich, a well-known public place, so no private location reaches the
// public repository. Every asset is generated here (a pixel-art knight, a
// short fanfare, a grey arch), so there is nothing to license.
//
// Usage (from GpsPlusSlamJs_TourViewer): node scripts/build-sample-tour.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

import {
  TextReader,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipWriter,
} from "@zip.js/zip.js";
import {
  parseTourManifest,
  serializeTourManifest,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { metresPerDegreeAt } from "osm-h3/spatial/metres-per-degree";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "public", "samples", "marienplatz-tour.zip");
/**
 * A fixed date, so a rebuild with unchanged content gives the same bytes.
 * Local time on purpose: the zip's DOS date is written from the local
 * clock fields, so a local-time date reads the same in every time zone
 * (the extended UTC timestamp is left out with it, in `ZIP_ENTRY_OPTIONS`).
 */
const FIXED_DATE = new Date(2026, 9, 5, 12, 0, 0);
/** Entry options for a zip with the same bytes in every time zone. */
export const ZIP_ENTRY_OPTIONS = Object.freeze({
  lastModDate: FIXED_DATE,
  extendedTimestamp: false,
});

// --- The knight: pixel art, 24 x 40 cells, each 8 x 8 pixels. ---
const KNIGHT = [
  "..........KKKK..........",
  ".........KSSSSK.........",
  "........KSSSSSSK........",
  "........KSKKKKSK........",
  "........KSKEEKSK........",
  "........KSSSSSSK........",
  ".........KSSSSK.........",
  "..........KSSK..........",
  "......KKKKKKKKKKKK......",
  ".....KRRRRRRRRRRRRK.....",
  "....KRRRRRRWWRRRRRRK....",
  "...KSKRRRRRWWRRRRRKSK...",
  "...KSKRRRWWWWWWRRRKSK...",
  "...KSKRRRWWWWWWRRRKSK...",
  "...KSKRRRRRWWRRRRRKSK...",
  "...KSKRRRRRWWRRRRRKSK...",
  "...KSKRRRRRWWRRRRRKSK...",
  "...KSKRRRRRRRRRRRRKSK...",
  "...KSKKKKKKKKKKKKKKSK...",
  "...KSKGGGGGGGGGGGGKSK...",
  "...KGKKKKKKKKKKKKKKGK...",
  "....K.KRRRRRRRRRRK.K....",
  "......KRRRRRRRRRRK......",
  "......KRRRRRRRRRRK......",
  "......KRRRRKKRRRRK......",
  "......KSSSK..KSSSK......",
  "......KSSSK..KSSSK......",
  "......KSSSK..KSSSK......",
  "......KSSSK..KSSSK......",
  "......KSSSK..KSSSK......",
  "......KSSSK..KSSSK......",
  "......KSSSK..KSSSK......",
  "......KSSSK..KSSSK......",
  "......KSSSK..KSSSK......",
  "......KSSSK..KSSSK......",
  "......KSSSK..KSSSK......",
  ".....KKSSSK..KSSSKK.....",
  "....KSSSSSK..KSSSSSK....",
  "....KKKKKKK..KKKKKKK....",
  "........................",
];
const COLOURS = {
  ".": [0, 0, 0, 0],
  K: [30, 30, 36, 255], // outline
  S: [176, 184, 196, 255], // steel
  E: [20, 20, 24, 255], // visor slit
  R: [168, 28, 36, 255], // red tabard
  W: [240, 228, 196, 255], // the cross
  G: [212, 170, 60, 255], // gold belt
};
const SCALE = 8;

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

export function knightPng() {
  const width = KNIGHT[0].length * SCALE;
  const height = KNIGHT.length * SCALE;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = KNIGHT[Math.floor(y / SCALE)];
    raw[y * (width * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < width; x += 1) {
      const rgba = COLOURS[row[Math.floor(x / SCALE)]];
      raw.set(rgba, y * (width * 4 + 1) + 1 + x * 4);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  return {
    width,
    height,
    bytes: Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk("IHDR", header),
      pngChunk("IDAT", deflateSync(raw, { level: 9 })),
      pngChunk("IEND", Buffer.alloc(0)),
    ]),
  };
}

// --- The fanfare: three rising notes, 16 kHz mono 16-bit WAV. ---
export function fanfareWav() {
  const rate = 16_000;
  const notes = [
    [523.25, 0.25],
    [659.25, 0.25],
    [783.99, 0.6],
  ];
  const samples = [];
  for (const [freq, seconds] of notes) {
    const count = Math.round(rate * seconds);
    for (let i = 0; i < count; i += 1) {
      const envelope = Math.min(1, i / 400, (count - i) / 1600);
      samples.push(
        Math.round(
          0.35 * 32767 * envelope * Math.sin((2 * Math.PI * freq * i) / rate),
        ),
      );
    }
  }
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(s, i * 2));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** 16-bit mono PCM `samples` at `rate` as a WAV file. */
function wavOf(samples, rate) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(s, i * 2));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** A seeded generator (mulberry32), so a rebuild writes the same bytes. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- The narration: a stand-in for a guide's voice, 8 kHz mono. ---
// No recorded voice is licence-clean to ship, so this is a hummed line:
// syllable-long glides of a low buzz through two vowel-like resonances,
// in three phrases, one per sentence of its transcript.
function narrationWav() {
  const rate = 8_000;
  const random = seeded(7);
  const samples = [];
  for (let phrase = 0; phrase < 3; phrase += 1) {
    const syllables = 6 + phrase;
    for (let s = 0; s < syllables; s += 1) {
      const count = Math.round(rate * (0.16 + 0.12 * random()));
      const pitch = 120 + 30 * random() - 4 * s;
      const formant = 500 + 700 * random();
      for (let i = 0; i < count; i += 1) {
        const t = i / rate;
        const envelope = Math.sin((Math.PI * i) / count);
        const buzz =
          Math.sin(2 * Math.PI * pitch * t) +
          0.5 *
            Math.sin(2 * Math.PI * formant * t) *
            Math.sin(2 * Math.PI * pitch * t);
        samples.push(Math.round(0.25 * 32767 * envelope * buzz * 0.66));
      }
    }
    for (let i = 0; i < rate * 0.5; i += 1) samples.push(0);
  }
  return wavOf(samples, rate);
}

// --- The market: a soft murmur that loops, 8 kHz mono. ---
// Smoothed noise under a slow swell, faded at both ends of the loop so a
// zone repeating it never clicks.
function marketWav() {
  const rate = 8_000;
  const seconds = 6;
  const count = rate * seconds;
  const random = seeded(11);
  const samples = [];
  let low = 0;
  for (let i = 0; i < count; i += 1) {
    low += 0.08 * (random() * 2 - 1 - low);
    const swell = 0.7 + 0.3 * Math.sin((2 * Math.PI * i) / count);
    const edge = Math.min(1, i / 800, (count - i) / 800);
    samples.push(Math.round(0.5 * 32767 * low * swell * edge * 4));
  }
  return wavOf(
    samples.map((s) => Math.max(-32767, Math.min(32767, s))),
    rate,
  );
}

// --- The arch: two pillars and a lintel, one grey mesh, a GLB. ---
export function boxGeometry(cx, cy, cz, sx, sy, sz, positions, indices) {
  const base = positions.length / 3;
  for (const [x, y, z] of [
    [-1, -1, -1],
    [1, -1, -1],
    [1, 1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
    [1, -1, 1],
    [1, 1, 1],
    [-1, 1, 1],
  ]) {
    positions.push(cx + (x * sx) / 2, cy + (y * sy) / 2, cz + (z * sz) / 2);
  }
  for (const [a, b, c] of [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [3, 7, 6],
    [3, 6, 2],
    [0, 4, 7],
    [0, 7, 3],
    [1, 2, 6],
    [1, 6, 5],
  ]) {
    indices.push(base + a, base + b, base + c);
  }
}

function archGlb() {
  const positions = [];
  const indices = [];
  boxGeometry(-1.2, 1.25, 0, 0.5, 2.5, 0.5, positions, indices);
  boxGeometry(1.2, 1.25, 0, 0.5, 2.5, 0.5, positions, indices);
  boxGeometry(0, 2.75, 0, 2.9, 0.5, 0.5, positions, indices);
  const pos = Buffer.from(new Float32Array(positions).buffer);
  const idx = Buffer.from(new Uint16Array(indices).buffer);
  const bin = Buffer.concat([
    pos,
    idx,
    Buffer.alloc((4 - (idx.length % 4)) % 4),
  ]);
  const min = [0, 1, 2].map((k) =>
    Math.min(...positions.filter((_, i) => i % 3 === k)),
  );
  const max = [0, 1, 2].map((k) =>
    Math.max(...positions.filter((_, i) => i % 3 === k)),
  );
  const gltf = {
    asset: { version: "2.0", generator: "build-sample-tour.mjs" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: "arch" }],
    meshes: [
      {
        primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }],
      },
    ],
    materials: [
      {
        pbrMetallicRoughness: {
          baseColorFactor: [0.62, 0.6, 0.56, 1],
          metallicFactor: 0,
          roughnessFactor: 0.9,
        },
      },
    ],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.length, target: 34962 },
      {
        buffer: 0,
        byteOffset: pos.length,
        byteLength: idx.length,
        target: 34963,
      },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: positions.length / 3,
        type: "VEC3",
        min,
        max,
      },
      {
        bufferView: 1,
        componentType: 5123,
        count: indices.length,
        type: "SCALAR",
      },
    ],
  };
  return glbOf(gltf, bin);
}

/** A binary glTF of `gltf` and its one binary chunk `bin` (4-byte aligned). */
export function glbOf(gltf, bin) {
  let json = Buffer.from(JSON.stringify(gltf), "utf8");
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const jsonHead = Buffer.alloc(8);
  jsonHead.writeUInt32LE(json.length, 0);
  jsonHead.writeUInt32LE(0x4e4f534a, 4); // "JSON"
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(bin.length, 0);
  binHead.writeUInt32LE(0x004e4942, 4); // "BIN\0"
  return Buffer.concat([header, jsonHead, json, binHead, bin]);
}

// --- The tour. Marienplatz, Munich: the Mariensaeule (the column) and two
// spots about 30 m from it.
const COLUMN = { lat: 48.137393, lon: 11.575493 };
const PER_DEG = metresPerDegreeAt(COLUMN.lat);
// Each station's `alt` is ELLIPSOIDAL, as a phone's GPS reports it: the
// ground there (orthometric, about 516 m above sea level) plus the geoid's
// undulation N (EGM96, 45.68 m here). The ground was read from Mapterhorn's
// z14 tile 14/8718/5685 (fetched 2026-10-22, Terrarium-decoded, bilinear
// between pixel centres): 515.83 m at the column, 514.17 m at the gate,
// 516.23 m at the steps. The 3D editor draws a station at alt - N, so each
// stands on the ground it draws (src/sample-tour.test.ts holds it).
export function geoAt(northM, eastM, altM) {
  return {
    lat: COLUMN.lat + northM / PER_DEG.north,
    lon: COLUMN.lon + eastM / PER_DEG.east,
    alt: altM,
    headingDeg: 0,
  };
}

// A story's knight stands 1 m off his station's spot toward where the
// visitor comes from, facing that way (the walk is unchanged: he greets
// the visitor as he arrives). `fromDeg`: that direction's heading,
// clockwise from north; the station's frame has x north, y up, z east.
export function facingFrom(fromDeg) {
  const round = (v) => Math.round(v * 1e6) / 1e6 || 0;
  const r = (fromDeg * Math.PI) / 180;
  const half = ((90 - fromDeg) * Math.PI) / 360;
  return {
    position: [round(Math.cos(r)), 0, round(Math.sin(r))],
    rotation: [0, round(Math.sin(half)), 0, round(Math.cos(half))],
  };
}

/** The heading (degrees) from the station at (north, east) to the one at
 *  (fromNorth, fromEast), in metres from the column. */
export function headingTo([north, east], [fromNorth, fromEast]) {
  const deg = (Math.atan2(fromEast - east, fromNorth - north) * 180) / Math.PI;
  return (deg + 360) % 360;
}

const AT_COLUMN = [0, 0];
const AT_GATE = [-10, 28];
const AT_STEPS = [25, 12];

export function buildSampleTour() {
  const knight = knightPng();
  return {
    // Every station has a geo pose of its own and a story holding its
    // blocks in the order a visitor meets them. The gate holds two stories,
    // so a visitor meets the picker; beside the stories, the items a guide
    // would leave standing in the square, to read at any time.
    tour: {
      version: 5,
      minor: 0,
      title: "The knight of Marienplatz (sample)",
      order: "fixed",
      assets: [
        {
          id: "knight",
          path: "content/knight.png",
          width: knight.width,
          height: knight.height,
        },
        { id: "fanfare", path: "content/fanfare.wav" },
        { id: "voice", path: "content/voice.wav" },
        { id: "market", path: "content/market.wav" },
        { id: "arch", path: "content/arch.glb" },
      ],
      stations: [
        {
          id: "column",
          title: "The column",
          geo: geoAt(...AT_COLUMN, 561.5),
          activateRadiusM: 30,
          foundRadiusM: 5,
          hint: "arrow",
          children: [
            {
              id: "column-sign",
              kind: "shortText",
              view: "pin",
              caption: "The Marian Column",
              description:
                "Raised in 1638, when the Swedish occupation of the city had ended.",
              pose: { position: [2.5, 0, -2.5], rotation: [0, 0, 0, 1] },
            },
            {
              id: "column-herald",
              kind: "character",
              view: "speak",
              name: "The herald",
              image: "knight",
              caption: "Hear ye! Sir Konrad awaits you at the column.",
              voice: "fanfare",
              pose: { position: [-3, 0, -2], rotation: [0, 0, 0, 1] },
            },
            {
              id: "column-squire",
              kind: "character",
              view: "bubble",
              name: "The squire",
              image: "knight",
              caption: "I polish his armour. Every single day.",
              pose: { position: [-3, 0, 2], rotation: [0, 0, 0, 1] },
            },
            {
              // A narration circle: its card opens within 6 m and plays
              // on a tap. Its sound is a hummed stand-in for a voice.
              id: "column-voice",
              kind: "audio",
              view: "spot",
              audio: "voice",
              title: "The column's story",
              transcript:
                "The column was raised in 1638. It thanks the city for surviving the war. The figure on top is the Virgin Mary.",
              radiusM: 6,
              pose: { position: [4, 0, 3], rotation: [0, 0, 0, 1] },
            },
            {
              id: "konrad-welcome",
              kind: "folder",
              role: "story",
              title: "Sir Konrad's welcome",
              children: [
                {
                  id: "konrad-greets",
                  kind: "character",
                  view: "speak",
                  name: "Sir Konrad",
                  image: "knight",
                  caption:
                    "Halt, traveller! I guard this square. Will you help me find the old gate?",
                  voice: "fanfare",
                  // The walk starts here: he faces south.
                  pose: facingFrom(180),
                  advance: { mode: "tap" },
                },
                {
                  id: "ask",
                  kind: "choice",
                  prompt: "Help the knight?",
                  options: [
                    { id: "yes", label: "Of course", goto: "konrad-thanks" },
                    { id: "no", label: "Not right now", goto: "konrad-sighs" },
                  ],
                },
                {
                  id: "konrad-sighs",
                  kind: "longText",
                  view: "card",
                  title: "The column",
                  body: "Sir Konrad sighs. Come back when you can - the gate is a few steps east.",
                  pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
                  advance: { mode: "tap" },
                },
                {
                  id: "konrad-thanks",
                  kind: "longText",
                  view: "card",
                  title: "The column",
                  body: "Splendid! Walk about 30 m east, to the corner of the square.",
                  pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
                  advance: { mode: "tap" },
                },
              ],
            },
          ],
        },
        {
          id: "gate",
          title: "The old gate",
          geo: geoAt(...AT_GATE, 559.9),
          activateRadiusM: 30,
          foundRadiusM: 5,
          hint: "arrow",
          children: [
            {
              id: "market-lectern",
              kind: "longText",
              view: "lectern",
              title: "The market square",
              body: "For centuries this square was the city's market. Grain was sold here, and until 1854 the square was called Schrannenplatz, after the grain trade.",
              pose: { position: [-2.5, 0, 2.5], rotation: [0, 0, 0, 1] },
            },
            {
              // Heard by itself within 20 m, at full within 4 m.
              id: "market-sound",
              kind: "audio",
              view: "zone",
              audio: "market",
              title: "The market",
              maxM: 20,
              minM: 4,
              volume: 0.5,
              pose: { position: [-4, 0, -3], rotation: [0, 0, 0, 1] },
            },
            {
              id: "old-gate",
              kind: "folder",
              role: "story",
              title: "The old gate",
              children: [
                {
                  id: "old-arch",
                  kind: "model",
                  view: "placed",
                  asset: "arch",
                  // The arch file's own largest side: drawn at scale 1.
                  sizeM: 3,
                  title: "Here stood the old gate. Imagine riding through it.",
                  pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
                  advance: { mode: "tap" },
                },
              ],
            },
            {
              id: "gate-toll",
              kind: "folder",
              role: "story",
              title: "The toll",
              children: [
                {
                  id: "konrad-toll",
                  kind: "character",
                  view: "speak",
                  name: "Sir Konrad",
                  image: "knight",
                  caption:
                    "Every cart paid its toll at this gate. You, traveller, may pass for free.",
                  pose: facingFrom(headingTo(AT_GATE, AT_COLUMN)),
                  advance: { mode: "tap" },
                },
                {
                  id: "toll-salt",
                  kind: "longText",
                  view: "card",
                  title: "The toll",
                  body: "Salt made this city rich: the salt carts rolled through here on their way west, and every one of them paid.",
                  pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
                  advance: { mode: "tap" },
                },
              ],
            },
          ],
        },
        {
          id: "steps",
          title: "The town hall steps",
          geo: geoAt(...AT_STEPS, 561.9),
          activateRadiusM: 30,
          foundRadiusM: 5,
          hint: "arrow",
          children: [
            {
              id: "town-hall-sign",
              kind: "shortText",
              view: "pin",
              caption: "The New Town Hall",
              description:
                "Built between 1867 and 1908. Look up at eleven: the figures in its tower dance to the chimes.",
              pose: { position: [2.5, 0, 2.5], rotation: [0, 0, 0, 1] },
            },
            {
              id: "farewell",
              kind: "folder",
              role: "story",
              title: "Farewell",
              children: [
                {
                  id: "konrad-farewell",
                  kind: "character",
                  view: "speak",
                  name: "Sir Konrad",
                  image: "knight",
                  caption: "You found every place. Farewell, and thank you!",
                  pose: facingFrom(headingTo(AT_STEPS, AT_GATE)),
                  advance: { mode: "tap" },
                },
              ],
            },
          ],
        },
      ],
    },
    files: {
      "content/knight.png": knight.bytes,
      "content/fanfare.wav": fanfareWav(),
      "content/voice.wav": narrationWav(),
      "content/market.wav": marketWav(),
      "content/arch.glb": archGlb(),
    },
  };
}

export async function buildSampleTourZip() {
  const { tour, files } = buildSampleTour();
  const writer = new ZipWriter(new Uint8ArrayWriter(), { level: 0 });
  const options = ZIP_ENTRY_OPTIONS;
  // Through the format's own reader and writer: a tour the reader
  // refuses fails the build, not the phone.
  await writer.add(
    "tour.json",
    new TextReader(serializeTourManifest(parseTourManifest(tour))),
    options,
  );
  for (const [name, bytes] of Object.entries(files)) {
    await writer.add(
      name,
      new Uint8ArrayReader(new Uint8Array(bytes)),
      options,
    );
  }
  return writer.close();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bytes = await buildSampleTourZip();
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, bytes);
  console.log(`wrote ${OUT} (${String(bytes.length)} bytes)`);
}
