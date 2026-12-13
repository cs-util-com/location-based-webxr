/**
 * Tests for the shared shader-patch chaining.
 *
 * Why this file matters: the cloud shadow, the atmosphere haze and the
 * painted ground all patch materials that may already carry a compile hook.
 * A patch that replaces the earlier hook drops its effect with nothing
 * reported, and a program cache key that loses the earlier hook lets
 * three.js reuse one compiled program for two materials that need
 * different ones.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { chainShaderPatch, insertAfterAnchor } from './chain-shader-patch.js';

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** A minimal shader as three.js hands it to `onBeforeCompile`. */
function shader(): Shader {
  return {
    vertexShader: 'void main() {}',
    fragmentShader: '#include <common>\nvoid main() {}',
    uniforms: {},
  } as unknown as Shader;
}

const RENDERER = {} as THREE.WebGLRenderer;

describe('chainShaderPatch', () => {
  // WHY THIS TEST MATTERS: the earlier hook (a displacement, a slope
  // treatment) must still run, and before the patch, which may anchor on
  // what it wrote.
  it('runs the earlier hook first, then the patch', () => {
    const material = new THREE.MeshLambertMaterial();
    const order: string[] = [];
    material.onBeforeCompile = (s) => {
      order.push('earlier');
      s.fragmentShader += '\n// earlier';
    };
    chainShaderPatch(
      material,
      (s) => {
        order.push('patch');
        expect(s.fragmentShader).toContain('// earlier');
      },
      'patch'
    );
    material.onBeforeCompile(shader(), RENDERER);
    expect(order).toEqual(['earlier', 'patch']);
  });

  // WHY THIS TEST MATTERS: an earlier patch's own key names what that patch
  // compiles; dropping it would merge programs the earlier patch keeps apart.
  it("keeps the material's own earlier key in front of the suffix", () => {
    const material = new THREE.MeshLambertMaterial();
    material.customProgramCacheKey = () => 'earlier';
    chainShaderPatch(material, () => {}, 'patch');
    expect(material.customProgramCacheKey()).toBe('earlier|patch');
  });

  // WHY THIS TEST MATTERS: three's default key is the TEXT of the hook, read
  // when the key is asked for. After the patch that text would be the
  // wrapper's for every material, so a material with an earlier hook and
  // one without would share one program. The earlier text must be taken at
  // install.
  it('keeps the earlier hook text when the material has no key of its own', () => {
    const hooked = new THREE.MeshLambertMaterial();
    hooked.onBeforeCompile = (s) => {
      s.fragmentShader += '\n// slope hook';
    };
    const plain = new THREE.MeshLambertMaterial();
    chainShaderPatch(hooked, () => {}, 'patch');
    chainShaderPatch(plain, () => {}, 'patch');
    expect(hooked.customProgramCacheKey()).toContain('// slope hook');
    expect(hooked.customProgramCacheKey().endsWith('|patch')).toBe(true);
    expect(hooked.customProgramCacheKey()).not.toBe(
      plain.customProgramCacheKey()
    );
  });

  // WHY THIS TEST MATTERS: a patch that heals itself after a later hook
  // replaced it still has its own old key installed, which describes the
  // REPLACED hook. Kept as a prefix, it would give the healed material the
  // same key as before the replacement.
  it('treats a stale key as absent and keys on the current hook text', () => {
    const material = new THREE.MeshLambertMaterial();
    const first = chainShaderPatch(material, () => {}, 'patch');
    material.onBeforeCompile = (s) => {
      s.fragmentShader += '\n// late hook';
    };
    const second = chainShaderPatch(material, () => {}, 'patch', {
      staleKey: first.key,
    });
    expect(second.key()).toContain('// late hook');
    expect(second.key()).not.toContain(first.key());
  });

  // WHY THIS TEST MATTERS: callers record the installed hook and key to
  // tell later whether their patch is still in place, and three.js must
  // recompile the material after the patch.
  it('returns the installed hook and key and marks the material for a recompile', () => {
    const material = new THREE.MeshLambertMaterial();
    const version = material.version;
    const { hook, key } = chainShaderPatch(material, () => {}, 'patch');
    expect(material.onBeforeCompile).toBe(hook);
    expect(material.customProgramCacheKey).toBe(key);
    expect(material.version).toBeGreaterThan(version);
  });
});

describe('insertAfterAnchor', () => {
  // WHY THIS TEST MATTERS: a string replacement expands `$&`, `$1` and
  // `$$` in the inserted text; GLSL written later may hold any of them, and
  // the expansion would compile into a different shader with no error here.
  it('inserts the code literally, `$` patterns included', () => {
    const code = '\n// $& $1 $$ $`';
    expect(
      insertAfterAnchor('a #include <x> b', '#include <x>', code, 'p')
    ).toBe(`a #include <x>${code} b`);
  });

  // WHY THIS TEST MATTERS: a three.js update that renames a chunk must fail
  // loudly at compile, naming the patch and the anchor, instead of drawing
  // unpatched.
  it('throws naming the place and the anchor when the anchor is missing', () => {
    expect(() =>
      insertAfterAnchor(
        'void main() {}',
        '#include <x>',
        '//',
        'my patch: the fragment shader'
      )
    ).toThrow(
      'my patch: the fragment shader has no "#include <x>" to patch after'
    );
  });
});
