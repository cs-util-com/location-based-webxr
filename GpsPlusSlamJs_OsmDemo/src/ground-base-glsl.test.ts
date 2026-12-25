/**
 * Why these tests matter: the ground filters the satellite picture by hand,
 * so that a missing tile leaves no dark seam. A wrong corner's weight or a sum
 * that is not divided by what was found still compiles and looks right where
 * every tile came. So the shader's own text runs here, on numbers.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  GROUND_BASE_GLSL,
  isLowCountry,
  lowRegionMark,
} from "gps-plus-slam-app-framework/visualization/ground-base-colour";

import { createGroundBase } from "./ground-base.js";

type Value = number | number[];

const each = (f: (...n: number[]) => number) =>
  function (...values: Value[]): Value {
    const size = Math.max(
      ...values.map((v) => (Array.isArray(v) ? v.length : 0)),
    );
    const at = (i: number) =>
      f(...values.map((v) => (Array.isArray(v) ? v[i]! : v)));
    return size === 0 ? at(0) : Array.from({ length: size }, (_, i) => at(i));
  };
const vector =
  (size: number, whole = false) =>
  (...values: Value[]): Value => {
    const all = values.flat().map((v) => (whole ? Math.trunc(v) : v));
    return all.length === 1 ? Array<number>(size).fill(all[0]!) : all;
  };

/** The GLSL the function uses, as far as it needs it. */
const BUILT_IN = {
  dot: (a: number[], b: number[]) =>
    a.reduce((sum, v, i) => sum + v * b[i]!, 0),
  log: Math.log,
  min: each(Math.min),
  smoothstep: (from: number, to: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
    return t * t * (3 - 2 * t);
  },
  op: {
    "+": each((a, b) => a + b),
    "-": each((a, b) => a - b),
    "*": each((a, b) => a * b),
    "/": each((a, b) => a / b),
    "&": each((a, b) => a & b),
    ">>": each((a, b) => a >> b),
  },
  swizzle: (v: number[], names: string): Value => {
    const picked = [...names].map((n) => v["xyzwrgba".indexOf(n) % 4]!);
    return picked.length === 1 ? picked[0]! : picked;
  },
  floor: each(Math.floor),
  max: each(Math.max),
  mix: each((a, b, t) => a + (b - a) * t),
  step: each((edge, x) => (x < edge ? 0 : 1)),
  clamp: each((x, low, high) => Math.min(high, Math.max(low, x))),
  vec2: vector(2),
  vec3: vector(3),
  vec4: vector(4),
  ivec2: vector(2, true),
};

const LEVELS = [["&"], [">>"], ["+", "-"], ["*", "/"]];

/** One GLSL expression as JavaScript over `BUILT_IN`. */
function expression(text: string): string {
  const tokens = text.match(/\d[\d.]*(?:e-?\d+)?|[\w.]+|>>|[-+*/&(),]/g) ?? [];
  let next = 0;
  const atom = (): string => {
    const token = tokens[next++]!;
    if (token === "-") return `g.op["-"](0, ${atom()})`;
    let code: string;
    let swizzled: string | undefined;
    if (token === "(") {
      code = level(0);
      next++;
    } else if (/^[\d.]/.test(token)) {
      return token;
    } else if (tokens[next] === "(") {
      next++;
      const inner: string[] = [];
      while (tokens[next] !== ")") {
        inner.push(level(0));
        if (tokens[next] === ",") next++;
      }
      next++;
      code = `g.${token}(${inner.join(", ")})`;
    } else {
      const [name, names] = token.split(".");
      code = `g.${name!}`;
      swizzled = names;
    }
    return swizzled === undefined ? code : `g.swizzle(${code}, "${swizzled}")`;
  };
  const level = (depth: number): string => {
    const operators = LEVELS[depth];
    if (operators === undefined) return atom();
    let code = level(depth + 1);
    while (operators.includes(tokens[next]!)) {
      const operator = tokens[next++]!;
      code = `g.op["${operator}"](${code}, ${level(depth + 1)})`;
    }
    return code;
  };
  return level(0);
}

/** A GLSL function's body as JavaScript; its names live in `g`. */
function body(glsl: string): string {
  return glsl
    .replace(/\/\/.*$/gm, "")
    .replace(/for \([^)]*\) \{([^}]*)\}/, (_, inner: string) => {
      const lines = body(inner);
      return `for (g.i = 0; g.i < 4; g.i++) { ${lines} }\n`;
    })
    .split(/(?<=[;}])\n/)
    .map((line) => {
      const said =
        /^\s*(?:(?:i?vec\d|float)\s+)?(\w+)\s*([-+*/]?)=\s*([^=]*);/s.exec(
          line,
        );
      if (said) {
        const [, name, operator, value] = said;
        const code = expression(value!);
        return `g.${name!} = ${operator ? `g.op["${operator}"](g.${name!}, ${code})` : code};`;
      }
      const back = /^\s*return (.*);/s.exec(line);
      return back ? `return ${expression(back[1]!)};` : line;
    })
    .join("\n");
}

const functionBody = (code: string, head: string) => {
  const from = code.indexOf(head);
  expect(from).toBeGreaterThan(-1);
  return code.slice(code.indexOf("{", from) + 1, code.indexOf("\n}", from));
};

const NEAR = [0.3, 0.4, 0.2];
const SEA = [0.05, 0.2, 0.25];
const GAIN = 2.2;
const MISSING = [0, 0, 0, -1];

/** A shader function's own text, run on numbers. */
const runs =
  <Out = number[]>(
    code: string,
    name: string,
    args: readonly string[],
    more: object = {},
    type = "vec3",
  ) =>
  (...values: Value[]) =>
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- the shader's own text, translated above
    new Function("g", body(functionBody(code, `${type} ${name}(`)))({
      ...BUILT_IN,
      ...more,
      ...Object.fromEntries(values.map((value, i) => [args[i]!, value])),
    }) as Out;

/** The two functions of the shared text. */
const mapColour = runs(GROUND_BASE_GLSL, "groundMapColour", [
  "satellite",
  "near",
]);
const baseColour = runs(
  GROUND_BASE_GLSL,
  "groundBaseColour",
  [
    "near",
    "sea",
    "satellite",
    "clear",
    "land",
    "landMix",
    "seaMix",
    "picture",
    "gain",
  ],
  { groundMapColour: mapColour },
);
const seaAt = runs<number>(
  GROUND_BASE_GLSL,
  "groundSeaAt",
  ["heightM"],
  {},
  "float",
);
const waterOf = runs<number>(
  GROUND_BASE_GLSL,
  "groundWater",
  ["coarse", "sea", "level", "low", "heightM"],
  {},
  "float",
);

/** The fragment shader of the bare wall. */
function bareCode(): string {
  const wall = new THREE.MeshBasicMaterial();
  const base = createGroundBase({
    lit: new THREE.MeshStandardMaterial(),
    ramp: new THREE.MeshBasicMaterial(),
    ground: new THREE.Mesh(),
    scene: new THREE.Scene(),
    neutral: () => 0,
    water: () => 0,
  });
  base.paintBare(wall);
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.basic.vertexShader,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader,
  } as THREE.WebGLProgramParametersWithUniforms;
  wall.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader.fragmentShader;
}

/**
 * The base colour the shader text gives at a place of a 2 x 2 picture whose
 * texels are 1 m wide, the first centre at (0.5, 0.5), far from the street.
 */
function baseAt(
  texels: readonly number[][],
  x: number,
  y: number,
  {
    picture = 1,
    heightM = 100,
    painted = 0,
  }: {
    picture?: number;
    heightM?: number;
    painted?: number;
  } = {},
): number[] {
  return runs(bareCode(), "groundBaseHere", ["painted"], {
    vGroundBaseXZ: [x, -y],
    baseCut: "the picture",
    baseCutPlace: [0, 0, 2, 2],
    // The ground's y counts from 60 m above the sea.
    vGroundBaseY: heightM - 60,
    baseHeights: [60, 0, 1],
    baseSquare: [0, 0, 5568],
    groundHeightHere: () => heightM,
    groundSeaAt: seaAt,
    groundWater: waterOf,
    baseNear: NEAR,
    baseSea: SEA,
    baseLandMix: 1,
    baseSeaMix: 1,
    basePicture: picture,
    baseGain: GAIN,
    textureSize: () => [2, 2],
    texelFetch: (_: string, [column, row]: [number, number]) =>
      texels[row * 2 + column],
    groundBaseColour: baseColour,
  })(painted);
}

/** South-west, south-east, north-west, north-east. */
const TEXELS = [
  [0.1, 0, 0, 1],
  [0, 0.1, 0, 1],
  [0, 0, 0.1, 1],
  [0.1, 0.1, 0.1, 1],
];

/** The same by hand: what was found, by its weight, then the neutral. */
function wanted(texels: readonly number[][], right: number, up: number) {
  const weights = [
    (1 - right) * (1 - up),
    right * (1 - up),
    (1 - right) * up,
    right * up,
  ].map((weight, i) => (texels[i]![3]! < 0 ? 0 : weight));
  const known = weights.reduce((sum, weight) => sum + weight, 0);
  return [0, 1, 2].map((k) => {
    const picture = texels.reduce((sum, t, i) => sum + t[k]! * weights[i]!, 0);
    // `picture` is already weighted by `known`.
    return NEAR[k]! * (1 - known) + picture * GAIN;
  });
}

const close = (colour: readonly number[]) =>
  colour.map((v) => expect.closeTo(v, 9) as number);

describe("the satellite picture under the city, as the shader filters it", () => {
  it("is the bilinear sample where every tile came", () => {
    for (const [right, up] of [
      [0.2, 0.3],
      [0.7, 0.1],
      [0, 0.9],
    ] as const) {
      expect(baseAt(TEXELS, 0.5 + right, 0.5 + up)).toEqual(
        close(wanted(TEXELS, right, up)),
      );
    }
  });

  it("keeps the others' colour whole beside a missing corner, whichever it is", () => {
    for (let gone = 0; gone < 4; gone++) {
      const texels = TEXELS.map((texel, i) => (i === gone ? MISSING : texel));
      expect(baseAt(texels, 0.7, 0.8)).toEqual(close(wanted(texels, 0.2, 0.3)));
      // On one land colour the seam would show first: only the neutral and
      // that colour may mix.
      const plain = texels.map((t) => (t === MISSING ? t : [0.1, 0.1, 0.1, 1]));
      expect(baseAt(plain, 1, 1)).toEqual(
        close(NEAR.map((near) => near * 0.25 + 0.1 * GAIN * 0.75)),
      );
    }
  });

  it("is the neutral where nothing came", () => {
    const none = [MISSING, MISSING, MISSING, MISSING];
    expect(baseAt(none, 1, 1.2)).toEqual(close(NEAR));
  });

  // Why this matters: the picture's mask has texels of kilometres. By it alone
  // a river outside the painted map was a row of dark blobs, and a harbour's
  // land had the water's near black.
  it("is water by the ground's height, in the painted water's colour", () => {
    const at = (heightM: number, texels = TEXELS) =>
      baseAt(texels, 1, 1, { picture: 0, heightM });
    expect(at(0)).toEqual(close(SEA));
    expect(at(-2)).toEqual(close(SEA));
    const land = at(100);
    expect(land).not.toEqual(close(SEA));
    expect(at(2)).toEqual(close(land));
    // A picture's dark texel that is half water gives the land no colour.
    const shore = TEXELS.map(() => [0.001, 0.002, 0.01, 0.5]);
    expect(at(100, shore)).toEqual(close(NEAR));
    // The heights are there before the picture.
    expect(at(0, [MISSING, MISSING, MISSING, MISSING])).toEqual(close(SEA));
  });

  // Why this matters: the painted map knows rivers high over the sea; from
  // 30 km up its colours are gone, its water stays. Where it has not loaded
  // it says land: that word cut a bar of land across the Hudson.
  it("adds the painted map's water, and does not take its land", () => {
    const at = (heightM: number, painted: number) =>
      baseAt(TEXELS, 1, 1, { picture: 0, heightM, painted });
    expect(at(500, 1)).toEqual(close(SEA));
    expect(at(0, 0)).toEqual(close(SEA));
  });
});

describe("the ground's height over the sea, as the shader finds it", () => {
  const heightAt = (x: number, y: number, z: number, rim = 1) =>
    runs<number>(
      bareCode(),
      "groundHeightHere",
      [],
      {
        abs: each(Math.abs),
        vGroundBaseXZ: [x, z],
        vGroundBaseY: y,
        baseHeights: [12, 0, rim],
        baseSquare: [0, 0, 5568],
      },
      "float",
    )();

  // Why this matters: the ground's rim is drawn 2 to 5 m lower than it lies,
  // for the Earth's curve. By that height a bar of land crossed the Hudson
  // along the city's edge, and the streets beside it were blue.
  it("takes the Earth's curve back at the rim, and only there", () => {
    const drop = (x: number, z: number) => (x * x + z * z) / 12_742_000;
    expect(heightAt(5568, -12 - drop(5568, 0), 0)).toBeCloseTo(0, 6);
    expect(heightAt(5568, 3 - drop(5568, 5568), 5568)).toBeCloseTo(15, 6);
    expect(heightAt(5268, -12, 0)).toBeCloseTo(0, 6);
    expect(heightAt(0, -12, 0)).toBe(0);
    // Without the outer ring the edge is not lowered.
    expect(heightAt(5568, -12, 0, 0)).toBe(0);
  });
});

describe("the water by the heights", () => {
  it("knows the sea, and not the land above or far below it", () => {
    for (const [heightM, sea] of [
      [0, 1],
      [-2, 1],
      [0.25, 1],
      [1, 0],
      [-4, 0],
      [300, 0],
    ] as const) {
      expect(seaAt(heightM)).toBe(sea);
    }
  });

  // Why this matters: a plain is as level as a lake, and behind a dike the
  // fields lie at the sea's height. Only near the picture's water may either
  // be one; where the picture is sure, a height does not take its water away.
  it("takes a lake and a low country's sea only near the picture's water", () => {
    // coarse, sea, level, low, height
    expect(waterOf(0, 1, 1, 0, 0)).toBe(1);
    expect(waterOf(0, 0, 1, 0, 300)).toBe(0);
    expect(waterOf(0.5, 0, 1, 0, 300)).toBe(1);
    expect(waterOf(0, 1, 1, 1, 0)).toBe(0);
    expect(waterOf(0.5, 1, 1, 1, 0)).toBe(1);
    // The streets behind the lake's dike, and the lake.
    expect(waterOf(0.5, 1, 0, 2, -2)).toBe(0);
    expect(waterOf(0.5, 1, 0, 2, -0.5)).toBe(1);
    expect(waterOf(0, 1, 0, 2, -0.5)).toBe(0);
    // Only there: Gouda's lakes and New York's harbour lie as deep.
    expect(waterOf(0.5, 1, 0, 1, -2)).toBe(1);
    // Rough land beside the water, and the middle of a lake.
    expect(waterOf(0.8, 0, 0, 0, 300)).toBe(0);
    expect(waterOf(1, 0, 0, 0, 300)).toBe(1);
  });

  // Why this matters: a texel on the Hudson is all water and reaches onto the
  // shore; it drew a blurred blue stripe through Harlem's streets.
  it("does not take the picture's word on uneven ground just over the sea", () => {
    expect(waterOf(1, 0, 0, 0, 5)).toBe(0);
    // A lake that low, a polder, and ground under the sea's heights.
    expect(waterOf(1, 0, 1, 0, 5)).toBe(1);
    expect(waterOf(1, 0, 0, 1, 5)).toBe(1);
    expect(waterOf(1, 0, 0, 0, -20)).toBe(1);
  });

  // Why this matters: the harbour basins of New York are deeper than the
  // sea's heights too, and must not switch its rivers off.
  it("calls a country low from one height in fifty under its sea", () => {
    const heights = (low: number) =>
      Array.from({ length: 1000 }, (_, i) => (i < low ? -4 : 3));
    expect(isLowCountry(heights(10))).toBe(false);
    expect(isLowCountry(heights(30))).toBe(true);
    expect(isLowCountry([NaN, NaN, -4, NaN])).toBe(true);
    expect(isLowCountry([])).toBe(false);
    // Every second height only: the low ones are not among them.
    expect(isLowCountry([1, -4, 1, -4], 2)).toBe(false);
  });

  // Why this matters: New Orleans' streets lie as low as New York's rivers, so
  // no height tells them apart, and the town was drawn as sea.
  it("knows the towns below the sea by their place, and no tidal river", () => {
    for (const [lat, lng, mark] of [
      [29.965, -90.075, 2], // New Orleans, its water never under -1 m
      [52.63, 4.75, 1], // Alkmaar
      [53.2, 5.8, 1], // Leeuwarden
      [52.0115, 4.7105, 1], // Gouda, whose lakes lie at -2 m
    ] as const) {
      expect(lowRegionMark({ lat, lng })).toBe(mark);
    }
    for (const [lat, lng] of [
      [40.758, -73.985], // New York
      [43.295, 5.37], // Marseille
      [53.55, 8.58], // Bremerhaven, on the tidal Weser
      [52.754, 0.4], // King's Lynn, on the Great Ouse
      [51.225, 4.398], // Antwerp and its docks
      [29.965, 90.075],
    ] as const) {
      expect(lowRegionMark({ lat, lng })).toBe(0);
    }
  });
});

describe("the satellite's land in the map's colours", () => {
  /** The painted ground's neutral, linear. */
  const MAP = [0.397, 0.462, 0.144];
  const lightOf = (c: readonly number[]) =>
    0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  /** The picture's own values, linear: rain forest, fields, sand, snow. */
  const FOREST = [0.007, 0.016, 0.003];
  const FIELDS = [0.084, 0.08, 0.031];
  const SAND = [0.376, 0.254, 0.138];
  const SNOW = [0.9, 0.95, 0.94];

  // Why this matters: the picture is five times darker than the painted map,
  // so the land around the city turned dark as soon as it took the picture.
  it("shows open land as bright as the map's ground, forests dark, snow white", () => {
    const level = lightOf(MAP);
    const light = (c: number[]) => lightOf(mapColour(c, MAP));
    expect(light(FIELDS) / level).toBeGreaterThan(0.95);
    expect(light(FIELDS) / level).toBeLessThan(1.05);
    expect(light(SAND) / level).toBeGreaterThan(0.95);
    expect(light(FOREST) / level).toBeGreaterThan(0.15);
    expect(light(FOREST) / level).toBeLessThan(0.35);
    expect(light(SNOW)).toBeGreaterThan(0.85);
    // The hue is the picture's: green forests, brown sand.
    const [r, g, b] = mapColour(FOREST, MAP);
    expect(g).toBeGreaterThan(1.3 * r!);
    expect(g).toBeGreaterThan(2 * b!);
    const sand = mapColour(SAND, MAP);
    expect(sand[0]).toBeGreaterThan(sand[1]!);
  });

  // Why this matters: a darker pixel that came out lighter would draw rings
  // around every forest.
  it("never turns the order of two brightnesses round", () => {
    let last = 0;
    for (let k = 0.02; k <= 12; k *= 1.03) {
      const now = lightOf(
        mapColour(
          FIELDS.map((v) => v * k),
          MAP,
        ),
      );
      expect(now).toBeGreaterThanOrEqual(last - 1e-9);
      last = now;
    }
  });

  // Why this matters: the picture's sea is nearly black beside the painted
  // map's, and from far out the Earth is the plain picture.
  it("gives the water the map's colour, until the picture is whole", () => {
    const seen = FOREST.map((v) => v * GAIN);
    const base = (land: number, landMix: number, picture: number) =>
      baseColour(MAP, SEA, FOREST, 1, land, landMix, 1, picture, GAIN);
    expect(base(0, 1, 0)).toEqual(close(SEA));
    expect(base(0, 1, 1)).toEqual(close(seen));
    expect(base(1, 1, 1)).toEqual(close(seen));
    expect(base(1, 1, 0)).toEqual(close(mapColour(FOREST, MAP)));
    expect(base(1, 0, 0)).toEqual(close(MAP));
  });
});
