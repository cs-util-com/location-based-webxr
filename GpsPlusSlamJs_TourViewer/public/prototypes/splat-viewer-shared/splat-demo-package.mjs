/**
 * A made-up splat package for the splat viewer prototypes, which share it: an 84 m walk through a drawn
 * courtyard, in three stretches (good, weak, poor), as the splat trainer page
 * would save it. No recording, no photo and no real place is in it. Runs in a
 * browser and in Node, without a library.
 *
 * - buildDemoPackage({ density, seed }) -> SplatPackage
 * - packageFile(pkg) -> Blob: the same package as a zip, for a test of readPackage
 * - readPackage(blob) -> Promise<SplatPackage>: a real saved package; rejects
 *   with a PackageError whose `kind` is 'not-a-package' | 'practice' |
 *   'newer' | 'damaged' | 'empty'
 *
 * SplatPackage: {
 *   manifest,                      // splat-package.json as it is today
 *   stretches: [{ info, ply }],    // info = its manifest entry; ply = ArrayBuffer or null
 *   path: [[x, y, z, metres], ...] | null
 * }
 *
 * `path` is where the camera went. A real package holds it from version 1 on;
 * for one of version 0, or with a damaged line, it is null. A design must
 * still work without it.
 *
 * Space: metres, y up, the walk starts at the origin (eye height, so the
 * ground is about 1.5 m below) and heads towards -z. Each PLY is the common
 * binary Gaussian splat layout (x y z, f_dc_0..2, opacity as a logit,
 * scale_0..2 as logarithms, rot_0..3 with w first).
 */

const MANIFEST_NAME = 'splat-package.json';
const SH0 = 0.28209479177387814;
const GROUND_Y = -1.5;
const LENGTH_M = 84;
const OVERLAP_M = 3;

const PLY_FIELDS = [
  'x', 'y', 'z',
  'f_dc_0', 'f_dc_1', 'f_dc_2',
  'opacity',
  'scale_0', 'scale_1', 'scale_2',
  'rot_0', 'rot_1', 'rot_2', 'rot_3',
];

/** What each stretch looks like: how far splats are off their surface, how
 *  much too large they are, and how many float in the air. */
const STRETCHES = [
  {
    fromM: 0, toM: 30, blur: 0.006, grow: 1, floaters: 0.003,
    info: { photos: 118, attempts: 1, verdict: 'good', reasons: [], atCameraDb: 25.1, heldOutDb: 24.2 },
  },
  {
    fromM: 30, toM: 60, blur: 0.05, grow: 1.9, floaters: 0.012,
    info: { photos: 96, attempts: 1, verdict: 'weak', reasons: ['many blurry photos'], atCameraDb: 20.4, heldOutDb: 18.7 },
  },
  {
    fromM: 60, toM: LENGTH_M, blur: 0.2, grow: 3.4, floaters: 0.04,
    info: { photos: 41, attempts: 2, verdict: 'poor', reasons: ['photos far apart', 'many blurry photos'], atCameraDb: 16.2, heldOutDb: 14.6 },
  },
];

function randomFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The walked line: a gentle bend, then straight on. */
function pathAt(m) {
  const bend = 3.5 * Math.sin((m / LENGTH_M) * Math.PI);
  return [bend, 0, -m];
}

/** Everything that stands in the courtyard, as surfaces to put splats on.
 *  `at` is metres along the walk; each draws one point with its size, colour
 *  and the axis its splats are flat along. */
function sceneParts() {
  const parts = [];
  const add = (at, weight, draw) => parts.push({ at, weight, draw });

  // Ground: a gravel path between two lawns, in 2 m slices.
  for (let m = -4; m < LENGTH_M + 6; m += 2) {
    add(m, 1500, (r) => {
      const along = m + r() * 2;
      const [cx] = pathAt(Math.max(0, Math.min(LENGTH_M, along)));
      const side = (r() * 2 - 1) * 7;
      const onPath = Math.abs(side) < 1.4;
      const n = r();
      return {
        p: [cx + side, GROUND_Y, -along],
        size: [0.075, 0.008, 0.075],
        rgb: onPath
          ? [0.62 + n * 0.16, 0.57 + n * 0.15, 0.49 + n * 0.13]
          : [0.2 + n * 0.12, 0.36 + n * 0.18, 0.16 + n * 0.07],
      };
    });
  }

  // A brick wall with windows on the left, plaster on the right.
  for (let m = -2; m < LENGTH_M + 4; m += 2) {
    add(m, 1300, (r) => {
      const along = m + r() * 2;
      const h = r() * 4.6;
      const [cx] = pathAt(Math.max(0, Math.min(LENGTH_M, along)));
      const window = along % 5 > 1.6 && along % 5 < 3.2 && h > 1.4 && h < 3.2;
      const joint = h % 0.3 < 0.04 || (along + (Math.floor(h / 0.3) % 2) * 0.3) % 0.6 < 0.04;
      const n = r() * 0.1;
      return {
        p: [cx - 7, GROUND_Y + h, -along],
        size: [0.008, 0.055, 0.06],
        rgb: window
          ? [0.18 + n, 0.25 + n, 0.33 + n]
          : joint
            ? [0.72, 0.68, 0.62]
            : [0.58 + n, 0.29 + n, 0.22 + n],
      };
    });
    add(m, 700, (r) => {
      const along = m + r() * 2;
      const h = r() * 3.4;
      const [cx] = pathAt(Math.max(0, Math.min(LENGTH_M, along)));
      const stripe = h < 0.6;
      const n = r() * 0.07;
      return {
        p: [cx + 7, GROUND_Y + h, -along],
        size: [0.008, 0.08, 0.08],
        rgb: stripe ? [0.42 + n, 0.42 + n, 0.44 + n] : [0.86 + n, 0.8 + n, 0.67 + n],
      };
    });
  }

  // Trees: a trunk and a crown, alternating sides.
  for (let i = 0; i < 9; i++) {
    const m = 5 + i * 9;
    const [cx] = pathAt(m);
    const x = cx + (i % 2 === 0 ? -3.8 : 3.9);
    add(m, 900, (r) => {
      const a = r() * Math.PI * 2;
      const n = r() * 0.1;
      return {
        p: [x + Math.cos(a) * 0.16, GROUND_Y + r() * 2.2, -m + Math.sin(a) * 0.16],
        size: [0.03, 0.07, 0.03],
        rgb: [0.33 + n, 0.24 + n, 0.17 + n],
      };
    });
    add(m, 6500, (r) => {
      const u = r() * 2 - 1;
      const a = r() * Math.PI * 2;
      const radius = 1.45 * Math.cbrt(0.35 + 0.65 * r());
      const s = Math.sqrt(1 - u * u);
      const n = r();
      const light = 0.5 + 0.5 * u;
      return {
        p: [x + Math.cos(a) * s * radius, GROUND_Y + 3.3 + u * radius * 0.85, -m + Math.sin(a) * s * radius],
        size: [0.05, 0.03, 0.05],
        rgb: [0.16 + 0.22 * light + n * 0.08, 0.3 + 0.32 * light + n * 0.1, 0.1 + 0.1 * light],
      };
    });
  }

  // One landmark per stretch, so a person knows where they are: a red
  // bench, a round fountain, a blue door in an arch.
  const box = (m, dx, y, half, rgb, weight) =>
    add(m, weight, (r) => {
      const [cx] = pathAt(m);
      const face = Math.floor(r() * 3);
      const q = [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1];
      q[face] = q[face] < 0 ? -1 : 1;
      const size = [0.03, 0.03, 0.03];
      size[face] = 0.006;
      const n = r() * 0.06;
      return {
        p: [cx + dx + q[0] * half[0], GROUND_Y + y + q[1] * half[1], -m + q[2] * half[2]],
        size,
        rgb: rgb.map((c) => c + n),
      };
    });
  box(14, 2.4, 0.45, [0.28, 0.04, 0.9], [0.78, 0.16, 0.13], 2600);
  box(14, 2.66, 0.8, [0.04, 0.3, 0.9], [0.78, 0.16, 0.13], 2600);
  box(14, 2.4, 0.2, [0.05, 0.2, 0.75], [0.2, 0.2, 0.22], 900);
  add(45, 7000, (r) => {
    const [cx] = pathAt(45);
    const a = r() * Math.PI * 2;
    const water = r() < 0.4;
    const radius = water ? 1.05 * Math.sqrt(r()) : 1.15 + r() * 0.12;
    const n = r() * 0.08;
    return {
      p: [cx + 3.6 + Math.cos(a) * radius, GROUND_Y + (water ? 0.42 : r() * 0.55), -45 + Math.sin(a) * radius],
      size: [0.03, water ? 0.006 : 0.03, 0.03],
      rgb: water ? [0.25 + n, 0.52 + n, 0.62 + n] : [0.7 + n, 0.69 + n, 0.66 + n],
    };
  });
  box(LENGTH_M - 2, 0, 1.3, [0.75, 1.3, 0.05], [0.12, 0.3, 0.68], 5200);
  box(LENGTH_M - 2, -1, 1.5, [0.22, 1.5, 0.22], [0.8, 0.77, 0.7], 2600);
  box(LENGTH_M - 2, 1, 1.5, [0.22, 1.5, 0.22], [0.8, 0.77, 0.7], 2600);
  box(LENGTH_M - 2, 0, 3.1, [1.25, 0.2, 0.22], [0.8, 0.77, 0.7], 2600);
  return parts;
}

function buildPly(rows) {
  const header =
    ['ply', 'format binary_little_endian 1.0', `element vertex ${rows.length}`]
      .concat(PLY_FIELDS.map((f) => `property float ${f}`), 'end_header')
      .join('\n') + '\n';
  const head = new TextEncoder().encode(header);
  const out = new ArrayBuffer(head.length + rows.length * PLY_FIELDS.length * 4);
  new Uint8Array(out).set(head);
  const view = new DataView(out, head.length);
  let at = 0;
  for (const row of rows) {
    for (const value of row) {
      view.setFloat32(at, value, true);
      at += 4;
    }
  }
  return out;
}

/** One splat as the PLY stores it. */
function rowOf({ p, size, rgb }, opacity, rot) {
  return [
    ...p,
    ...rgb.map((c) => (Math.min(1, Math.max(0, c)) - 0.5) / SH0),
    Math.log(opacity / (1 - opacity)),
    ...size.map((s) => Math.log(s)),
    ...rot,
  ];
}

/**
 * The made-up package. `density` 1 gives about 170,000 splats in all; a real
 * stretch holds up to 400,000, so try 2 or 3 for a speed check.
 */
export function buildDemoPackage({ density = 1, seed = 7 } = {}) {
  const random = randomFrom(seed);
  const parts = sceneParts();
  const gauss = () => (random() + random() + random() + random() - 2) * 0.87;
  const stretches = STRETCHES.map((s, i) => {
    const rows = [];
    const near = parts.filter((p) => p.at >= s.fromM - OVERLAP_M && p.at < s.toM + OVERLAP_M);
    for (const part of near) {
      const count = Math.round((part.weight * density) / s.grow);
      for (let k = 0; k < count; k++) {
        const splat = part.draw(random);
        splat.p = splat.p.map((v) => v + gauss() * s.blur);
        splat.size = splat.size.map((v) => v * s.grow * (0.7 + random() * 0.6));
        rows.push(rowOf(splat, 0.75 + random() * 0.23, [1, 0, 0, 0]));
      }
    }
    const floaters = Math.round(rows.length * s.floaters);
    for (let k = 0; k < floaters; k++) {
      const m = s.fromM + random() * (s.toM - s.fromM);
      const [cx] = pathAt(m);
      const tone = 0.35 + random() * 0.45;
      const size = 0.05 + random() * 0.09 * s.grow;
      rows.push(
        rowOf(
          {
            p: [cx + gauss() * 3, GROUND_Y + 0.6 + random() * 2.6, -m],
            size: [size, size * (0.2 + random() * 0.5), size * (0.4 + random())],
            rgb: [tone, tone * (0.92 + random() * 0.1), tone * (0.85 + random() * 0.15)],
          },
          0.15 + random() * 0.45,
          [random(), random(), random(), random()].map((v) => v * 2 - 1),
        ),
      );
    }
    return {
      info: {
        number: i + 1,
        fromM: s.fromM,
        toM: s.toM,
        ...s.info,
        marked: s.info.verdict !== 'good',
        splat: `stretches/0${i + 1}.ply`,
      },
      ply: buildPly(rows),
    };
  });
  const path = [];
  for (let m = 0; m <= LENGTH_M; m += 0.5) path.push([...pathAt(m), m]);
  return {
    manifest: {
      format: 'splat-package',
      version: 0,
      trainer: 'gpu',
      placeholder: false,
      walk: { photos: 255, lengthM: LENGTH_M, photoWidth: 411, photoHeight: 960 },
      stretches: stretches.map((s) => s.info),
    },
    stretches,
    path,
  };
}

export class PackageError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = 'PackageError';
    this.kind = kind;
  }
}

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** The package as a zip without compression. */
export function packageFile(pkg) {
  const entries = [
    [MANIFEST_NAME, new TextEncoder().encode(JSON.stringify(pkg.manifest, null, 2))],
    ...pkg.stretches
      .filter((s) => s.ply !== null)
      .map((s) => [s.info.splat, new Uint8Array(s.ply)]),
  ];
  const chunks = [];
  const directory = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBytes = new TextEncoder().encode(name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, nameBytes.length, true);
    central.setUint32(42, offset, true);
    chunks.push(local.buffer, nameBytes, data);
    directory.push(central.buffer, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const size = directory.reduce((n, part) => n + part.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...directory, end.buffer], { type: 'application/zip' });
}

async function zipEntries(blob) {
  const tailStart = Math.max(0, blob.size - 65_557);
  const tail = new DataView(await blob.slice(tailStart).arrayBuffer());
  let at = tail.byteLength - 22;
  while (at >= 0 && tail.getUint32(at, true) !== 0x06054b50) at--;
  if (at < 0) throw new PackageError('not-a-package', 'This file is not a zip file.');
  const count = tail.getUint16(at + 10, true);
  const size = tail.getUint32(at + 12, true);
  const start = tail.getUint32(at + 16, true);
  const dir = new DataView(await blob.slice(start, start + size).arrayBuffer());
  const entries = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    const nameLength = dir.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength));
    entries.set(name, {
      method: dir.getUint16(p + 10, true),
      packed: dir.getUint32(p + 20, true),
      offset: dir.getUint32(p + 42, true),
    });
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return entries;
}

async function entryBytes(blob, entry) {
  const head = new DataView(await blob.slice(entry.offset, entry.offset + 30).arrayBuffer());
  const from = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const raw = blob.slice(from, from + entry.packed);
  if (entry.method === 0) return raw.arrayBuffer();
  return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
}

export async function readPackage(blob) {
  let entries;
  try {
    entries = await zipEntries(blob);
  } catch (error) {
    if (error instanceof PackageError) throw error;
    throw new PackageError('damaged', 'The file is damaged and cannot be read.');
  }
  const manifestEntry = entries.get(MANIFEST_NAME);
  if (manifestEntry === undefined) {
    throw new PackageError('not-a-package', 'This zip was not saved by the splat trainer.');
  }
  let manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(await entryBytes(blob, manifestEntry)));
  } catch {
    throw new PackageError('damaged', 'The file is damaged and cannot be read.');
  }
  if (manifest?.format !== 'splat-package' || !Array.isArray(manifest.stretches)) {
    throw new PackageError('not-a-package', 'This zip was not saved by the splat trainer.');
  }
  if (manifest.version !== 0 && manifest.version !== 1) {
    throw new PackageError('newer', 'This file was saved by a newer version.');
  }
  if (manifest.placeholder === true) {
    throw new PackageError('practice', 'This file comes from a practice run and holds no splat.');
  }
  const stretches = [];
  for (const info of manifest.stretches) {
    const entry = typeof info.splat === 'string' ? entries.get(info.splat) : undefined;
    try {
      stretches.push({ info, ply: entry === undefined ? null : await entryBytes(blob, entry) });
    } catch {
      throw new PackageError('damaged', `Stretch ${info.number} is damaged and cannot be read.`);
    }
  }
  if (!stretches.some((s) => s.ply !== null)) {
    throw new PackageError('empty', 'This file holds no finished stretch.');
  }
  return { manifest, stretches, path: pathOf(manifest.line) };
}

/** The walked line of a real package, its pieces joined into one list; null
 *  when there is none, or one that is no list of places. */
function pathOf(line) {
  if (!Array.isArray(line)) return null;
  const path = line.flat().map((p) => [...(p?.position ?? []), p?.atM]);
  const whole = path.every((q) => q.length === 4 && q.every(Number.isFinite));
  return whole && path.length > 1 ? path : null;
}
