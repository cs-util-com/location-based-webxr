/**
 * Why these tests matter: the ground filters the satellite picture by hand,
 * so that a missing tile leaves no dark seam. A wrong corner's weight or a sum
 * that is not divided by what was found still compiles and looks right where
 * every tile came. So the shader's own text runs here, on numbers.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";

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
const GAIN = 2.2;
const MISSING = [0, 0, 0, -1];

/**
 * The base colour the shader text gives at a place of a 2 x 2 picture whose
 * texels are 1 m wide, the first centre at (0.5, 0.5), far from the street.
 */
function baseAt(texels: readonly number[][], x: number, y: number): number[] {
  const wall = new THREE.MeshBasicMaterial();
  const base = createGroundBase({
    lit: new THREE.MeshStandardMaterial(),
    ramp: new THREE.MeshBasicMaterial(),
    ground: new THREE.Mesh(),
    scene: new THREE.Scene(),
    neutral: () => 0,
  });
  base.paintBare(wall);
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.basic.vertexShader,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader,
  } as THREE.WebGLProgramParametersWithUniforms;
  wall.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  const code = shader.fragmentShader;
  const run = (text: string, names: object) =>
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- the shader's own text, translated above
    new Function("g", body(text))(names) as number[];
  const shared = functionBody(code, "vec3 groundBaseColour(");
  const names = ["near", "satellite", "land", "landMix", "seaMix", "gain"];
  return run(functionBody(code, "vec3 groundBaseHere("), {
    ...BUILT_IN,
    vGroundBaseXZ: [x, -y],
    baseCut: "the picture",
    baseCutPlace: [0, 0, 2, 2],
    baseNear: NEAR,
    baseLandMix: 1,
    baseSeaMix: 1,
    baseGain: GAIN,
    textureSize: () => [2, 2],
    texelFetch: (_: string, [column, row]: [number, number]) =>
      texels[row * 2 + column],
    groundBaseColour: (...values: Value[]) =>
      run(shared, {
        ...BUILT_IN,
        ...Object.fromEntries(values.map((value, i) => [names[i]!, value])),
      }),
  });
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
});
