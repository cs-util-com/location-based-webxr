/**
 * The texture samplers a material's fragment program takes, counted from the
 * text its compile hooks make of three's own shader: three's chunks put in,
 * the branches its defines leave out taken away. A GPU gives a fragment
 * program a fixed number of texture units (WebGL 2 promises 16), and one more
 * sampler than that does not link.
 *
 * Test support only: production never imports it.
 */
import * as THREE from "three";

type Defines = ReadonlyMap<string, string>;

/** `text` with three's chunks in place of its includes. */
function withChunks(text: string): string {
  return text.replace(
    /^[ \t]*#include +<([\w./]+)>/gm,
    (_, name: keyof typeof THREE.ShaderChunk) => {
      const chunk = THREE.ShaderChunk[name];
      if (chunk === undefined) throw new Error(`three has no chunk "${name}"`);
      return withChunks(chunk);
    },
  );
}

/** Whether a preprocessor condition holds; a name not defined counts as 0. */
function holds(condition: string, defines: Defines): boolean {
  const js = condition
    .replace(/\/\/.*$/, "")
    .replace(
      /defined\s*(?:\(\s*(\w+)\s*\)|(\w+))/g,
      (_, a?: string, b?: string) => (defines.has(a ?? b ?? "") ? "1" : "0"),
    )
    .replace(/\b[A-Za-z_]\w*\b/g, (name) => defines.get(name) || "0");
  if (!/^[\d\s.()&|!<>=+-]*$/.test(js)) {
    throw new Error(`cannot read the shader condition "${condition}"`);
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- numbers and operators only, checked above
  return Boolean(new Function(`return (${js});`)());
}

/** One open #if: whether its branch is on, and whether one has been. */
interface Branch {
  readonly outer: boolean;
  on: boolean;
  taken: boolean;
}

/** The #if of `word` and its condition, inside code that is `outer`. */
function opened(
  word: string,
  condition: string,
  outer: boolean,
  defines: Defines,
): Branch {
  const isOn =
    word === "if"
      ? holds(condition, defines)
      : defines.has(condition.split(/\s/)[0]!) === (word === "ifdef");
  return { outer, on: outer && isOn, taken: outer && isOn };
}

/** Moves `open` past a line; false when the line is no branch of an #if. */
function stepBranch(
  open: Branch[],
  word: string,
  condition: string,
  defines: Defines,
): boolean {
  if (/^if(n?def)?$/.test(word)) {
    const outer = open.every(({ on }) => on);
    open.push(opened(word, condition, outer, defines));
    return true;
  }
  if (!["elif", "else", "endif"].includes(word)) return false;
  const last = open.at(-1);
  if (!last) throw new Error(`the shader has an #${word} without its #if`);
  if (word === "endif") {
    open.pop();
    return true;
  }
  last.on =
    last.outer && !last.taken && (word === "else" || holds(condition, defines));
  last.taken ||= last.on;
  return true;
}

/** The preprocessor's word on a line and what follows it; empty for code. */
function directiveOf(line: string): { word: string; rest: string } {
  const [, word, rest] = /^\s*#\s*(\w+)\s*(.*?)\s*$/.exec(line) ?? ["", "", ""];
  return { word, rest };
}

/** Takes a #define or an #undef into `defines`. */
function stepDefine(
  defines: Map<string, string>,
  word: string,
  rest: string,
): void {
  const name = /^\w*/.exec(rest)![0];
  if (word === "define") defines.set(name, rest.slice(name.length).trim());
  if (word === "undef") defines.delete(name);
}

/** `text` without the branches that `given` and its own defines leave out. */
function preprocessed(
  text: string,
  given: Readonly<Record<string, unknown>>,
): { code: string; defines: Defines } {
  const defines = new Map(
    Object.entries(given).map(([name, value]) => [name, String(value)]),
  );
  const code: string[] = [];
  const open: Branch[] = [];
  for (const line of text.split("\n")) {
    const { word, rest } = directiveOf(line);
    if (stepBranch(open, word, rest, defines)) continue;
    if (!open.every(({ on }) => on)) continue;
    stepDefine(defines, word, rest);
    code.push(line);
  }
  if (open.length > 0) throw new Error("the shader has an #if left open");
  return { code: code.join("\n"), defines };
}

/**
 * The material's texture slots the count knows: `map` and `bumpMap` by their
 * defines below; `displacementMap` is read by the vertex program alone.
 */
const KNOWN_SLOTS: readonly string[] = ["map", "bumpMap", "displacementMap"];

/** Throws when a slot the count does not know holds a texture. */
function refuseUnknownSlots(material: THREE.Material): void {
  for (const [slot, value] of Object.entries(material)) {
    if (value instanceof THREE.Texture && !KNOWN_SLOTS.includes(slot)) {
      throw new Error(`the sampler count does not know the slot "${slot}"`);
    }
  }
}

/**
 * The samplers the fragment program of `material` takes in a scene with fog
 * and one directional light, by name, an array once per element. Only those
 * the code reads: a compiler drops the declaration of one it never reads. A
 * read inside a function that nothing calls counts, so the list can be too
 * long. What the scene adds is not counted: its environment map and the
 * lights' shadow maps take units of their own. Throws when the material has a
 * texture in a slot other than `map`, `bumpMap` and `displacementMap`, whose
 * samplers the list would miss.
 */
export function fragmentSamplers(
  material: THREE.MeshStandardMaterial,
): string[] {
  refuseUnknownSlots(material);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = {
    vertexShader,
    fragmentShader,
    uniforms: {},
  } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  const { code, defines } = preprocessed(withChunks(shader.fragmentShader), {
    ...material.defines,
    USE_FOG: "",
    NUM_DIR_LIGHTS: 1,
    ...(material.map ? { USE_MAP: "" } : {}),
    ...(material.bumpMap ? { USE_BUMPMAP: "" } : {}),
  });
  const bare = code.replace(/\/\*[^]*?\*\/|\/\/.*$/gm, "");
  const declared = bare.matchAll(
    /\buniform\s+(?:(?:lowp|mediump|highp)\s+)?[iu]?sampler\w+\s+(\w+)\s*(?:\[\s*(\w+)\s*\])?\s*;/g,
  );
  return [...declared].flatMap(([, name = "", length]) => {
    const reads = bare.match(new RegExp(`\\b${name}\\b`, "g"))?.length ?? 0;
    const count = Number(length ? (defines.get(length) ?? length) : 1);
    if (!Number.isInteger(count)) {
      throw new Error(`cannot read the length of the sampler array "${name}"`);
    }
    return reads > 1 ? Array<string>(count).fill(name) : [];
  });
}
