/**
 * Chaining a shader patch onto a material's earlier compile hook and
 * program cache key, and inserting patch code after a three.js anchor.
 *
 * WHY ONE IMPLEMENTATION. The cloud shadow, the atmosphere haze and the
 * painted ground each patch materials that may already carry a hook (a
 * height displacement, a slope treatment, another patch). Each must run
 * the earlier hook first and keep what the earlier key said, and the
 * subtle part is the same in all three: three's default key lives on the
 * prototype and returns the TEXT of `onBeforeCompile`, read when the key
 * is asked for. Once a patch replaces the hook, that text is the patch's
 * wrapper for every material, so a material with an earlier hook and one
 * without would share a program. The earlier hook's text is therefore
 * taken at install. Three copies of this would drift.
 *
 * A LATER HOOK THAT SETS NO KEY. Once a patch has set its own key, a hook
 * chained on afterwards by an installer that sets no key does not reach
 * the key at all: three.js asks the patch's key, which knows nothing of
 * it. Two materials that differ only in such a later hook then share one
 * program. Install keyless hooks first and the keyed patches after them.
 *
 * @see chain-shader-patch.ts.md
 */
import type {
  Material,
  WebGLProgramParametersWithUniforms,
  WebGLRenderer,
} from 'three';

/** A patch of the shader three.js is about to compile. */
export type ShaderPatch = (
  shader: WebGLProgramParametersWithUniforms,
  renderer: WebGLRenderer
) => void;

/** What {@link chainShaderPatch} installed on the material. */
export type ChainedShaderPatch = {
  /** The installed `onBeforeCompile`. */
  hook: Material['onBeforeCompile'];
  /** The installed `customProgramCacheKey`. */
  key: () => string;
};

/**
 * Installs `patch` on `material` after its earlier `onBeforeCompile`, and a
 * program cache key of the earlier key plus `|<keySuffix>`. The earlier key
 * is the material's own `customProgramCacheKey` when it has one (other
 * than `options.staleKey`, a key of the caller's that describes a hook
 * since replaced), else the earlier hook's text, taken now. Marks the
 * material for a recompile. Returns what it installed.
 */
export function chainShaderPatch(
  material: Material,
  patch: ShaderPatch,
  keySuffix: string,
  options: { staleKey?: (() => string) | undefined } = {}
): ChainedShaderPatch {
  const previousHook = material.onBeforeCompile.bind(material);
  const ownKey =
    Object.hasOwn(material, 'customProgramCacheKey') &&
    material.customProgramCacheKey !== options.staleKey;
  const earlierText = ownKey ? '' : material.onBeforeCompile.toString();
  const previousKey: () => string = ownKey
    ? material.customProgramCacheKey.bind(material)
    : () => earlierText;
  const hook: Material['onBeforeCompile'] = (shader, renderer) => {
    previousHook(shader, renderer);
    patch(shader, renderer);
  };
  const key = () => `${previousKey()}|${keySuffix}`;
  material.onBeforeCompile = hook;
  material.customProgramCacheKey = key;
  material.needsUpdate = true;
  return { hook, key };
}

/**
 * `source` with `code` inserted after the first `anchor`. Throws an Error
 * `<where> has no "<anchor>" to patch after` when the anchor is missing,
 * so a renamed three.js chunk fails at compile instead of drawing
 * unpatched.
 */
export function insertAfterAnchor(
  source: string,
  anchor: string,
  code: string,
  where: string
): string {
  if (!source.includes(anchor)) {
    throw new Error(`${where} has no "${anchor}" to patch after`);
  }
  // A function replacer: a string one would expand `$&`, `$1` or `$$` in
  // the code.
  return source.replace(anchor, () => `${anchor}${code}`);
}
