/**
 * Tests for the atmosphere haze patch.
 *
 * Why this file matters: the haze is injected into three.js's OWN material
 * programs via onBeforeCompile, which fails in three silent ways:
 *
 * - a patch that no longer finds its anchor in a newer three simply does not
 *   apply, and the scene loses its haze without an error;
 * - a patch that replaces a material's existing onBeforeCompile, or leaves
 *   the program cache key unchanged, makes materials with DIFFERENT inner
 *   patches share one compiled program (a building drawn with the ground's
 *   displacement shader);
 * - OsmDemo's AR mode reparents the same material instances into another
 *   WebGL context, where the desktop sky's LUT texture does not exist.
 *
 * The shaders here are three's real ShaderLib sources, not fixtures.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import {
  AtmosphereHaze,
  HAZE_LEVEL_KM,
  HazeAnchorError,
  hazeAlongViewLight,
  hazeAlongViewStartKm,
  hazeBoundaryFade,
  hazeExtinctionPerMetre,
  hazeGroundDistance,
  hazeMeanDensity,
  hazeMeanExtinction,
  hazeMeanOzone,
  hazeRiseM,
  hazeTransmittance,
} from './atmosphere-haze.js';
import type { AtmosphereUniforms } from './atmosphere-luts.js';
import { HORIZON_VEIL_GLSL, horizonVeilRise } from './horizon-veil.js';
import {
  EARTH_ATMOSPHERE,
  mediumAt,
  mieExtinctionForVisibility,
  transmittanceToTop,
  type Rgb,
} from './atmosphere-model.js';
import {
  miePhase,
  multiScattering,
  rayleighPhase,
  skyRadiance,
} from './atmosphere-scattering.js';

function sharedUniforms(): AtmosphereUniforms {
  return {
    atmMieExtinction: { value: 0.03 },
    atmTransmittanceLut: { value: new THREE.Texture() },
    atmMultiScatteringLut: { value: new THREE.Texture() },
    atmSkyViewLut: { value: new THREE.Texture() },
    atmSunDirection: { value: new THREE.Vector3(0, 1, 0) },
    atmSunCosZenith: { value: 1 },
    atmObserverRadius: { value: 6360.2 },
    atmRadianceToScene: { value: 0.002 },
  };
}

/** Run a material's onBeforeCompile on three's real library shader. */
function compile(material: THREE.Material, lib: keyof typeof THREE.ShaderLib) {
  const source = THREE.ShaderLib[lib];
  const shader = {
    vertexShader: source.vertexShader,
    fragmentShader: source.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(source.uniforms),
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

function haze() {
  const h = new AtmosphereHaze({ visibilityKm: 45 });
  h.sync({ sharedUniforms: sharedUniforms(), visibilityKm: 45 });
  return h;
}

describe('pure haze terms (the GLSL mirrors these)', () => {
  // The boundary fade has to COMPLETE at the fog's far distance, which is the
  // camera's far plane in OsmDemo: that is what makes the clip invisible.
  it('boundary fade is 0 at fog near, exactly 1 at fog far, and monotone', () => {
    expect(hazeBoundaryFade(100, 100, 400)).toBe(0);
    expect(hazeBoundaryFade(400, 100, 400)).toBe(1);
    expect(hazeBoundaryFade(900, 100, 400)).toBe(1);
    let previous = 0;
    for (let d = 100; d <= 400; d += 10) {
      const f = hazeBoundaryFade(d, 100, 400);
      expect(f).toBeGreaterThanOrEqual(previous);
      previous = f;
    }
  });

  // Physical extinction is the sea-level (observer-altitude) medium, per metre.
  it('extinction per metre is the medium at the observer, /1000', () => {
    const perKm = mediumAt(0.2, mieExtinctionForVisibility(45)).extinction;
    const perM = hazeExtinctionPerMetre(45, 0.2);
    for (let c = 0; c < 3; c++)
      expect(perM[c]).toBeCloseTo(perKm[c]! / 1000, 15);
  });

  // Hazier air hides distant geometry faster; blue goes first.
  it('transmittance falls with distance, faster in haze, blue first', () => {
    const clear = hazeTransmittance(5000, hazeExtinctionPerMetre(80, 0.2));
    const hazy = hazeTransmittance(5000, hazeExtinctionPerMetre(12, 0.2));
    expect(hazy[1]).toBeLessThan(clear[1]);
    expect(clear[2]).toBeLessThan(clear[0]);
  });
});

describe('AtmosphereHaze.apply', () => {
  // Every material family the demos use has the three anchors.
  it.each(['standard', 'physical', 'basic', 'lambert', 'phong'] as const)(
    'patches three’s real %s shader',
    (lib) => {
      const material = new THREE.MeshStandardMaterial();
      haze().apply(material);
      const shader = compile(material, lib);
      expect(shader.vertexShader).toContain(
        'vAtmViewPosition = mvPosition.xyz;'
      );
      expect(shader.fragmentShader).toContain('atmHazeMode');
      // Haze in LINEAR light, before tone mapping; the stock fog stays for mode 0.
      const hazeAt = shader.fragmentShader.indexOf('atmHazeKeep');
      const toneAt = shader.fragmentShader.indexOf(
        '#include <tonemapping_fragment>'
      );
      expect(hazeAt).toBeGreaterThan(0);
      expect(hazeAt).toBeLessThan(toneAt);
      expect(shader.fragmentShader).toContain('#include <fog_fragment>');
    }
  );

  // One update must reach every patched material: the haze's uniforms are
  // SHARED objects across materials, never per-material copies.
  it('attaches the haze uniform objects themselves', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const shader = compile(material, 'standard');
    expect(shader.uniforms.atmHazeMode).toBe(h.uniforms.atmHazeMode);
    expect(shader.uniforms.atmSunDirection).toBe(h.uniforms.atmSunDirection);
  });

  // An existing patch (OsmDemo's ground displacement, cell emissive) must
  // still run, before the haze.
  it('chains an existing onBeforeCompile', () => {
    const material = new THREE.MeshStandardMaterial();
    const previous = vi.fn();
    material.onBeforeCompile = previous;
    haze().apply(material);
    compile(material, 'standard');
    expect(previous).toHaveBeenCalledTimes(1);
  });

  // Two materials whose OTHER patches differ must never share a program.
  // three's default key is onBeforeCompile.toString(), which would be the
  // same haze wrapper for both.
  it('keeps program cache keys distinct for different prior patches', () => {
    const h = haze();
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshStandardMaterial();
    a.onBeforeCompile = (s) => void (s.vertexShader += '// ground');
    b.onBeforeCompile = (s) => void (s.vertexShader += '// cell');
    h.apply(a);
    h.apply(b);
    expect(a.customProgramCacheKey()).not.toBe(b.customProgramCacheKey());
    expect(a.customProgramCacheKey()).toContain('atmosphere-haze');
  });

  // Applying twice (a scene traversed twice) must not double-inject.
  it('is idempotent', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const once = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    h.apply(material);
    expect(material.onBeforeCompile).toBe(once);
    expect(material.customProgramCacheKey()).toBe(key);
  });

  // A newer three that renames a chunk must fail HERE, by name, not render
  // a haze-less scene silently.
  it('throws a named error when an anchor is missing', () => {
    const material = new THREE.MeshStandardMaterial();
    haze().apply(material);
    const shader = {
      vertexShader: 'void main() {}',
      fragmentShader: 'void main() {}',
      uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    expect(() =>
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer)
    ).toThrow(HazeAnchorError);
  });

  it('applies to every fog-capable material in a subtree, once each', () => {
    const h = haze();
    const group = new THREE.Group();
    const shared = new THREE.MeshStandardMaterial();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), shared));
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), shared));
    group.add(
      new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
    );
    const noFog = new THREE.MeshBasicMaterial({ fog: false });
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), noFog));
    expect(h.applyToObject(group)).toBe(2);
  });

  // WHY THIS TEST MATTERS. An app's own shader is skipped, because it may do
  // its own fog or lack the chunks the patch hooks (a compile error three
  // only logs). One written for the haze has to be able to say so, or its
  // objects stand dark on ground that has already turned pale. The flag must
  // not override the two other rules: no fog, and display-space colours.
  it('patches a ShaderMaterial only when it asks for the haze', () => {
    const h = haze();
    const shaderMaterial = (
      asks: boolean,
      options: THREE.ShaderMaterialParameters = {}
    ): THREE.ShaderMaterial => {
      const material = new THREE.ShaderMaterial({ fog: true, ...options });
      if (asks) material.userData.atmosphereHaze = true;
      return material;
    };
    const asking = shaderMaterial(true);
    const others = [
      shaderMaterial(false),
      shaderMaterial(true, { fog: false }),
      shaderMaterial(true, { toneMapped: false }),
    ];
    const group = new THREE.Group();
    for (const material of [asking, ...others]) {
      group.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    }
    expect(h.applyToObject(group)).toBe(1);
    expect(asking.customProgramCacheKey()).toContain('atmosphere-haze');
    for (const material of others) {
      expect(material.customProgramCacheKey()).not.toContain('atmosphere-haze');
    }
  });
});

describe('AtmosphereHaze modes and sync', () => {
  // AR renders the SAME material instances in another WebGL context, where
  // the desktop sky's LUT texture is meaningless. Fog mode swaps in a neutral
  // 1×1 texture and selects the stock fog; atmosphere mode restores the LUT.
  it('fog mode selects the stock fog and binds a neutral texture', () => {
    const shared = sharedUniforms();
    const h = new AtmosphereHaze({ visibilityKm: 45 });
    h.sync({ sharedUniforms: shared, visibilityKm: 45 });
    expect(h.uniforms.atmHazeMode.value).toBe(1);
    expect(h.uniforms.atmHazeSkyView.value).toBe(shared.atmSkyViewLut.value);
    h.setMode('fog');
    expect(h.uniforms.atmHazeMode.value).toBe(0);
    expect(h.uniforms.atmHazeSkyView.value).not.toBe(
      shared.atmSkyViewLut.value
    );
    h.setMode('atmosphere');
    expect(h.uniforms.atmHazeSkyView.value).toBe(shared.atmSkyViewLut.value);
  });

  // Before any atmosphere exists the haze must not sample an undefined
  // texture: it starts in fog mode with the neutral texture bound.
  it('starts in fog mode until the first sync', () => {
    const h = new AtmosphereHaze({ visibilityKm: 45 });
    expect(h.uniforms.atmHazeMode.value).toBe(0);
    expect(h.uniforms.atmHazeSkyView.value).toBeInstanceOf(THREE.DataTexture);
  });

  // THE LIFETIME RULE: patched materials hold the HAZE's uniform objects, so
  // replacing the atmosphere (the look-dev page's baseline switch, an app
  // rebuilding its sky) needs only a sync, never a re-patch.
  it('follows a replaced atmosphere through sync', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const shader = compile(material, 'standard');
    const next = sharedUniforms();
    next.atmSunDirection.value.set(1, 0, 0);
    next.atmRadianceToScene.value = 0.5;
    h.sync({ sharedUniforms: next, visibilityKm: 45 });
    expect((shader.uniforms.atmSunDirection!.value as THREE.Vector3).x).toBe(1);
    expect(shader.uniforms.atmRadianceToScene.value).toBe(0.5);
    expect(shader.uniforms.atmHazeSkyView.value).toBe(next.atmSkyViewLut.value);
  });

  // Visibility drives the extinction; a density scale is the demos' knob.
  it('updates extinction from visibility and density scale', () => {
    const h = haze();
    const before = h.uniforms.atmHazeExtinction.value.y;
    h.sync({ sharedUniforms: sharedUniforms(), visibilityKm: 12 });
    expect(h.uniforms.atmHazeExtinction.value.y).toBeGreaterThan(before);
    const hazy = h.uniforms.atmHazeExtinction.value.y;
    h.setDensityScale(2);
    expect(h.uniforms.atmHazeExtinction.value.y).toBeCloseTo(2 * hazy, 12);
    expect(() => h.setDensityScale(-1)).toThrow(RangeError);
  });
});

describe('AtmosphereHaze edge cases', () => {
  // Every fog-capable family applyToObject can reach must have the anchors
  // so labels and lines receive the same haze as meshes.
  it.each(['points', 'sprite', 'dashed', 'toon', 'matcap'] as const)(
    'patches three’s real %s shader',
    (lib) => {
      const material = new THREE.MeshStandardMaterial();
      haze().apply(material);
      const shader = compile(material, lib);
      expect(shader.vertexShader).toContain(
        'vAtmViewPosition = mvPosition.xyz;'
      );
      expect(shader.fragmentShader).toContain('atmHazeKeep');
    }
  );

  // ORDER, not just "was called": the previous patch runs first, so it sees
  // three's shader, and the haze sees the previous patch's output.
  it('runs the previous onBeforeCompile BEFORE the haze', () => {
    const material = new THREE.MeshStandardMaterial();
    let sawHaze = true;
    material.onBeforeCompile = (shader) => {
      sawHaze = shader.fragmentShader.includes('atmHazeMode');
    };
    haze().apply(material);
    compile(material, 'standard');
    expect(sawHaze).toBe(false);
  });

  // A material belongs to ONE haze: a second instance applying to it would
  // otherwise be skipped silently, leaving the material bound to the first
  // (possibly disposed) haze's uniforms.
  it('refuses a material that another haze already owns', () => {
    const material = new THREE.MeshStandardMaterial();
    haze().apply(material);
    expect(() => haze().apply(material)).toThrow(/another AtmosphereHaze/);
  });

  // The Mie term depends on altitude (scale height 1.2 km); the haze must use
  // the atmosphere's observer, not its own default.
  it('takes the observer altitude from the synced atmosphere', () => {
    const low = new AtmosphereHaze({ visibilityKm: 20 });
    const high = new AtmosphereHaze({ visibilityKm: 20 });
    const shared = sharedUniforms();
    low.sync({ sharedUniforms: shared, visibilityKm: 20 });
    shared.atmObserverRadius.value = 6360 + 1.5;
    high.sync({ sharedUniforms: shared, visibilityKm: 20 });
    expect(high.uniforms.atmHazeExtinction.value.y).toBeLessThan(
      low.uniforms.atmHazeExtinction.value.y
    );
  });

  it('rejects a non-finite or negative observer altitude', () => {
    expect(
      () =>
        new AtmosphereHaze({ visibilityKm: 20, observerAltitudeKm: Number.NaN })
    ).toThrow(RangeError);
    expect(
      () => new AtmosphereHaze({ visibilityKm: 20, observerAltitudeKm: -1 })
    ).toThrow(RangeError);
  });

  // toneMapped:false materials sit in display-referred values; fading them
  // toward a scene-linear sky would overshoot.
  it('leaves toneMapped:false materials alone', () => {
    const h = haze();
    const group = new THREE.Group();
    group.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(),
        new THREE.MeshBasicMaterial({ toneMapped: false })
      )
    );
    expect(h.applyToObject(group)).toBe(0);
  });
});

describe('AtmosphereHaze self-heals a replaced onBeforeCompile', () => {
  // Any installer that ASSIGNS onBeforeCompile after the haze silently drops
  // it, and with the haze's own cache key still in place three would even
  // reuse the OLD program. OsmDemo's installers all run before the haze today,
  // so this is a guard for any future installer. A re-apply (the demo
  // re-applies before each render) must notice the replacement, patch again,
  // and chain the new hook first.
  it('re-patches a material whose hook was replaced, chaining the new one first', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = `// installer\n${shader.vertexShader}`;
    };
    h.apply(material);
    const shader = compile(material, 'standard');
    expect(shader.vertexShader.startsWith('// installer')).toBe(true);
    expect(shader.fragmentShader).toContain('atmHazeKeep');
  });

  it('gives the re-patched material a key that names the new hook', () => {
    const h = haze();
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshStandardMaterial();
    h.apply(a);
    h.apply(b);
    b.onBeforeCompile = (s) => void (s.vertexShader += '// ground');
    h.apply(b);
    expect(b.customProgramCacheKey()).not.toBe(a.customProgramCacheKey());
    expect(b.customProgramCacheKey()).toContain('// ground');
    expect(b.customProgramCacheKey().match(/atmosphere-haze/g)).toHaveLength(1);
  });

  it('is still a no-op for an unchanged material, and applyToObject counts heals', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    expect(h.applyToObject(mesh)).toBe(1);
    const wrapper = material.onBeforeCompile;
    const version = material.version;
    expect(h.applyToObject(mesh)).toBe(0);
    expect(material.onBeforeCompile).toBe(wrapper);
    expect(material.version).toBe(version);
    material.onBeforeCompile = () => {};
    expect(h.applyToObject(mesh)).toBe(1);
    expect(material.onBeforeCompile).not.toBe(wrapper);
  });

  // A key someone set AFTER the haze (not the haze's own) is theirs, and is
  // kept as the prefix.
  it('keeps a custom key set after the haze', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    material.onBeforeCompile = () => {};
    material.customProgramCacheKey = () => 'mine';
    h.apply(material);
    expect(material.customProgramCacheKey()).toBe('mine|atmosphere-haze');
  });
});

describe('AtmosphereHaze.mode', () => {
  // The REQUESTED mode, so an AR session can restore exactly what it found
  // (applyArEnvironment switches to 'fog' and back).
  it('reports the requested mode, even before a sync supplies a LUT', () => {
    const h = haze();
    expect(h.mode).toBe('atmosphere');
    h.setMode('fog');
    expect(h.mode).toBe('fog');
  });
});

describe('AtmosphereHaze with a CHAINING installer after it', () => {
  // The installer style the repo prescribes ("chain, never assign", as
  // ground-slope-shader.ts does): capture the current hook, call it, then
  // patch. Run after the haze, the new hook already CONTAINS the haze; the
  // heal wrapped it again, and the shader declared the haze's varyings and
  // uniforms twice, a compile error three only logs (the material silently
  // stops drawing).
  it('patches exactly once when the replaced hook already runs the haze', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    h.applyToObject(mesh);
    const hazeHook = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      hazeHook(shader, renderer);
      shader.vertexShader += '\n// installer';
    };
    h.applyToObject(mesh);
    const shader = compile(material, 'standard');
    expect(
      shader.vertexShader.match(/varying vec3 vAtmViewPosition;/g)
    ).toHaveLength(1);
    expect(
      shader.fragmentShader.match(/uniform float atmHazeMode;/g)
    ).toHaveLength(1);
    expect(shader.vertexShader).toContain('// installer');
  });
});

describe('AtmosphereHaze.setVeil (a haze colour of its own)', () => {
  // WHY: an app may want its distance to fade toward a colour it chooses
  // rather than toward the sky in the view direction (OsmDemo's light dialog
  // tunes a bright veil while the sky stays as it is). Off by default, so
  // every existing haze renders exactly as before: the shader mixes with a
  // weight of 0, which returns the sky colour unchanged.
  it('is off by default, and a set veil is a scene-linear colour with weight 1', () => {
    const h = haze();
    expect(h.uniforms.atmHazeVeilOn.value).toBe(0);
    expect(h.veil).toBeNull();
    h.setVeil([0.5, 0.6, 0.7]);
    expect(h.uniforms.atmHazeVeilOn.value).toBe(1);
    expect(h.uniforms.atmHazeVeil.value.toArray()).toEqual([0.5, 0.6, 0.7]);
    expect(h.veil).toEqual([0.5, 0.6, 0.7]);
    h.setVeil(null);
    expect(h.uniforms.atmHazeVeilOn.value).toBe(0);
    expect(h.veil).toBeNull();
  });

  // WHY: a sync copies the atmosphere's state; the veil is the app's, so a
  // sun move or an exposure change must not drop it.
  it('survives a sync, and reaches patched materials through shared uniforms', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const shader = compile(material, 'standard');
    h.setVeil([0.2, 0.3, 0.4]);
    h.sync({ sharedUniforms: sharedUniforms(), visibilityKm: 20 });
    expect(shader.uniforms.atmHazeVeilOn.value).toBe(1);
    expect(shader.uniforms.atmHazeVeil).toBe(h.uniforms.atmHazeVeil);
  });

  // Why this test matters: the text is put together from parts, and with the
  // mean along the view the balance and the veil move below its switch. A
  // comment left behind would explain another line in the shader a reader sees
  // in the browser's tools; a part that no longer matches is left where it was
  // with no error.
  it('keeps the comment on balance and veil right above their line, with and without alongView', () => {
    for (const alongView of [false, true]) {
      const material = new THREE.MeshStandardMaterial();
      new AtmosphereHaze({ visibilityKm: 60, alongView }).apply(material);
      const lines = compile(material, 'standard').fragmentShader.split('\n');
      const veil = lines.findIndex((line) =>
        line.includes('atmHazeSky * atmHazeSkyBalance')
      );
      const comment = lines.findIndex((line) =>
        line.includes("The app's own veil colour in place of the sky's")
      );
      const between = lines.slice(comment, veil);
      expect(comment).toBeGreaterThan(0);
      expect(veil).toBeGreaterThan(comment);
      expect(
        lines.filter((line) => line.includes('own veil colour'))
      ).toHaveLength(1);
      // The rise's comment and weight stand between them only without the
      // option, whose text must not change.
      const code = between.filter((line) => !line.trim().startsWith('//'));
      expect(code).toHaveLength(alongView ? 0 : 1);
    }
  });

  // WHY: the veil replaces the sky's in-scatter colour, so it must enter
  // AFTER the sky-view lookup and before the blend that uses it; in the
  // stock-fog branch (AR) it has no part at all.
  it('mixes into the in-scatter colour after the sky lookup, only in atmosphere mode', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const f = compile(material, 'standard').fragmentShader;
    const lookupAt = f.indexOf('vec3 atmHazeSky = texture2D(');
    const veilAt = f.indexOf(
      'atmHazeSky = atmHazeSky * atmHazeSkyBalance * (1.0 - atmHazeVeilOn * atmVeilWeight) + atmHazeVeil * atmVeilWeight;'
    );
    const blendAt = f.indexOf(
      'gl_FragColor.rgb = gl_FragColor.rgb * atmHazeKeep'
    );
    expect(lookupAt).toBeGreaterThan(0);
    expect(veilAt).toBeGreaterThan(lookupAt);
    expect(blendAt).toBeGreaterThan(veilAt);
    expect(f.indexOf('if (atmHazeMode > 0.5)')).toBeLessThan(veilAt);
  });

  // WHY: a blend of looks weights the veil by its strength, with the colour
  // premultiplied by it (the sky's horizon veil takes the same pair), so a
  // blend never divides by a strength that is 0. The shader keeps
  // (1 - strength) of the balanced sky and adds the colour: strength 1 is
  // today's veil, strength 0 with no colour today's no veil. So off must
  // zero the colour too, or it would still be added.
  it('weights the veil by a strength, and off zeroes the premultiplied colour', () => {
    const h = haze();
    h.setVeil([0.1, 0.15, 0.2], 0.5);
    expect(h.uniforms.atmHazeVeilOn.value).toBe(0.5);
    expect(h.uniforms.atmHazeVeil.value.toArray()).toEqual([0.1, 0.15, 0.2]);
    expect(h.veil).toEqual([0.1, 0.15, 0.2]);
    expect(h.veilStrength).toBe(0.5);
    h.setVeil(null);
    expect(h.uniforms.atmHazeVeilOn.value).toBe(0);
    expect(h.uniforms.atmHazeVeil.value.toArray()).toEqual([0, 0, 0]);
    expect(h.veilStrength).toBe(0);
    for (const bad of [-0.1, 1.1, Number.NaN]) {
      expect(() => h.setVeil([0.1, 0.1, 0.1], bad)).toThrow(RangeError);
    }
    expect(h.uniforms.atmHazeVeilOn.value).toBe(0);
  });

  // WHY: the visible sky lets the veil fall off with the height above the
  // horizon (`SkyAtmosphere.setHorizonVeil`). A haze that kept the full veil
  // at every height drew the top of a far tower near white before the sky's
  // own darker colour. With the sky's rise and the sky's own weight in the
  // same direction, a fully hazed tower is the sky behind it.
  it('lets the veil fall off with height by the rise, with the weight the sky uses', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const shader = compile(material, 'standard');
    expect(shader.fragmentShader).toContain(HORIZON_VEIL_GLSL);
    expect(shader.fragmentShader).toContain(
      'atmHorizonVeilWeight(atmViewDir.y, atmHazeVeilRise)'
    );
    h.setVeil([0.5, 0.6, 0.7], 1, 3);
    expect(shader.uniforms.atmHazeVeilRise.value).toBe(horizonVeilRise(3));
  });

  // WHY: an app that names no rise has a sky without a veil, and its ground
  // must still fade to the full veil at every height.
  it('keeps the full veil at every height without a rise', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    h.setVeil([0.5, 0.6, 0.7], 1, 3);
    h.setVeil([0.5, 0.6, 0.7]);
    expect(h.uniforms.atmHazeVeilRise.value).toBe(0);
    expect(compile(material, 'standard').fragmentShader).toContain(
      'atmHazeVeilRise > 0.0 ? atmHorizonVeilWeight(atmViewDir.y, atmHazeVeilRise) : 1.0'
    );
    for (const bad of [-1, 91, Number.NaN]) {
      expect(() => h.setVeil([0.1, 0.1, 0.1], 1, bad)).toThrow(RangeError);
    }
    expect(h.veil).toEqual([0.5, 0.6, 0.7]);
  });

  it('refuses a colour that is not three finite values of at least 0, changing nothing', () => {
    const h = haze();
    h.setVeil([0.1, 0.1, 0.1]);
    for (const bad of [
      [Number.NaN, 0, 0],
      [0, -0.01, 0],
      [0, 0, Number.POSITIVE_INFINITY],
    ] as const) {
      expect(() => h.setVeil(bad)).toThrow(RangeError);
    }
    expect(h.veil).toEqual([0.1, 0.1, 0.1]);
  });
});

describe('AtmosphereHaze.setRim (the edge of a world that ends)', () => {
  // WHY: a ground that stops (a tile of a few km) shows its edge against the
  // void unless the haze has fully covered it there. The rim makes the
  // boundary fade complete by a distance from the ground's centre, whatever
  // the draw distance. Off by default, so every existing haze is unchanged.
  it('is off by default, and a set rim is its centre and its two radii', () => {
    const h = haze();
    expect(h.uniforms.atmHazeRimOn.value).toBe(0);
    expect(h.rim).toBeNull();
    h.setRim({ x: 10, z: -20 }, 1800, 2400);
    expect(h.uniforms.atmHazeRimOn.value).toBe(1);
    expect(h.uniforms.atmHazeRim.value.toArray()).toEqual([
      10, -20, 1800, 2400,
    ]);
    expect(h.rim).toEqual({
      centre: { x: 10, z: -20 },
      innerM: 1800,
      outerM: 2400,
      strength: 1,
    });
    h.setRim(null);
    expect(h.uniforms.atmHazeRimOn.value).toBe(0);
    expect(h.rim).toBeNull();
  });

  // WHY: the rim follows the veil's strength in a blend of looks, so it
  // fades in with the veil instead of switching on at once.
  it('takes a strength, which weights the rim term', () => {
    const h = haze();
    h.setRim({ x: 0, z: 0 }, 100, 200, 0.25);
    expect(h.uniforms.atmHazeRimOn.value).toBe(0.25);
    expect(h.rim).toEqual({
      centre: { x: 0, z: 0 },
      innerM: 100,
      outerM: 200,
      strength: 0.25,
    });
    for (const bad of [-0.1, 1.1, Number.NaN]) {
      expect(() => h.setRim({ x: 0, z: 0 }, 100, 200, bad)).toThrow(RangeError);
    }
    expect(h.uniforms.atmHazeRimOn.value).toBe(0.25);
  });

  // WHY: the rim only raises the boundary fade, so it can never make a near
  // thing clearer than the draw distance's own fade would; and it measures
  // in the world (the ground's frame), not from the camera.
  it('raises the boundary fade by the world distance from the centre, in atmosphere mode only', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const f = compile(material, 'standard').fragmentShader;
    const boundaryAt = f.indexOf('float atmBoundary');
    const rimAt = f.indexOf(
      'atmBoundary = max(atmBoundary, atmHazeRimOn * smoothstep(atmHazeRim.z, atmHazeRim.w,'
    );
    const keepAt = f.indexOf('vec3 atmHazeKeep');
    expect(boundaryAt).toBeGreaterThan(0);
    expect(rimAt).toBeGreaterThan(boundaryAt);
    expect(keepAt).toBeGreaterThan(rimAt);
    expect(f).toContain(
      'cameraPosition + (vec4(vAtmViewPosition, 0.0) * viewMatrix).xyz'
    );
    expect(f.indexOf('if (atmHazeMode > 0.5)')).toBeLessThan(rimAt);
  });

  // WHY: GLSL ES leaves smoothstep undefined when its edges do not rise,
  // and a NaN from it is not masked by a weight of 0 (0 * NaN is NaN, and
  // max() with a NaN may return it). So with no rim set (strength 0) the
  // term is not evaluated at all, the weight applies only inside the
  // branch, and the uniform's edges rise even before any setRim, for every
  // consumer of the haze.
  it('never evaluates the rim term while the rim is off, and its default edges rise', () => {
    const h = haze();
    const [, , inner, outer] = h.uniforms.atmHazeRim.value.toArray();
    expect(outer).toBeGreaterThan(inner);
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const f = compile(material, 'standard').fragmentShader;
    const guardAt = f.indexOf('if (atmHazeRimOn > 0.0) {');
    const rimAt = f.indexOf('smoothstep(atmHazeRim.z, atmHazeRim.w,');
    expect(guardAt).toBeGreaterThan(0);
    expect(rimAt).toBeGreaterThan(guardAt);
    expect(f.split('atmHazeRimOn * smoothstep')).toHaveLength(2);
    expect(f.indexOf('atmHazeRimOn * smoothstep')).toBeGreaterThan(guardAt);
  });

  it('refuses radii that do not rise or a centre that is not finite, changing nothing', () => {
    const h = haze();
    h.setRim({ x: 0, z: 0 }, 100, 200);
    expect(() => h.setRim({ x: 0, z: 0 }, 200, 200)).toThrow(RangeError);
    expect(() => h.setRim({ x: 0, z: 0 }, -1, 200)).toThrow(RangeError);
    expect(() => h.setRim({ x: Number.NaN, z: 0 }, 100, 200)).toThrow(
      RangeError
    );
    expect(() =>
      h.setRim({ x: 0, z: 0 }, 100, Number.POSITIVE_INFINITY)
    ).toThrow(RangeError);
    expect(h.rim).toEqual({
      centre: { x: 0, z: 0 },
      innerM: 100,
      outerM: 200,
      strength: 1,
    });
  });
});

describe('AtmosphereHaze.setGround (a coarse mesh in place of a round ground)', () => {
  // WHY: the shader cuts the way through the air at this distance. Straight
  // down it is the height; at a slant a little more than on a flat ground;
  // past the horizon there is none, and an Infinity there must stay one.
  it('finds the ground along a ray', () => {
    const R = 6_371_000;
    expect(hazeGroundDistance(1, 13_000, R)).toBeCloseTo(13_000, 6);
    const slant = hazeGroundDistance(Math.sin(Math.PI / 3), 13_000, R);
    const flat = 13_000 / Math.sin(Math.PI / 3);
    expect(slant).toBeGreaterThan(flat);
    expect(slant).toBeLessThan(flat * 1.002);
    const horizon = Math.sqrt(13_000 * (2 * R + 13_000));
    const atHorizon = horizon / (R + 13_000);
    expect(hazeGroundDistance(atHorizon * 1.0001, 13_000, R)).toBeLessThan(
      horizon
    );
    expect(hazeGroundDistance(atHorizon * 0.999, 13_000, R)).toBe(Infinity);
    expect(hazeGroundDistance(-0.5, 13_000, R)).toBe(Infinity);
  });

  // WHY: every app without a globe under it must keep its picture: off, the
  // way is the mesh's own distance and the branch is never entered.
  it('is off by default, and only ever shortens the way', () => {
    const h = haze();
    expect(h.uniforms.atmHazeGround.value.w).toBe(0);
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const shader = compile(material, 'standard');
    const f = shader.fragmentShader;
    const own = f.indexOf('float atmHazeWay = length(vAtmViewPosition);');
    const guard = f.indexOf('if (atmHazeGround.w > 0.0) {');
    const cut = f.indexOf('atmHazeWay = min(atmHazeWay,');
    expect(own).toBeGreaterThan(0);
    expect(guard).toBeGreaterThan(own);
    expect(cut).toBeGreaterThan(guard);
    expect(f.indexOf('exp(-atmHazeExtinction * atmHazeWay)')).toBeGreaterThan(
      cut
    );
    h.setGround({ up: { x: 0, y: 0, z: 1 }, heightM: 9000, radiusM: 6.371e6 });
    h.sync({ sharedUniforms: sharedUniforms(), visibilityKm: 20 });
    expect(
      (shader.uniforms.atmHazeGround!.value as THREE.Vector4).toArray()
    ).toEqual([0, 0, 1, 9000]);
    expect(shader.uniforms.atmHazeGroundRadius!.value).toBe(6.371e6);
    h.setGround(null);
    expect(h.uniforms.atmHazeGround.value.w).toBe(0);
  });

  // WHY: a NaN in a uniform is a black frame with no error to read.
  it('refuses what is not finite, changing nothing', () => {
    const h = haze();
    const up = { x: 0, y: 1, z: 0 };
    h.setGround({ up, heightM: 5, radiusM: 10 });
    for (const bad of [
      { up, heightM: Number.NaN, radiusM: 10 },
      { up: { ...up, x: Infinity }, heightM: 5, radiusM: 10 },
      { up, heightM: 5, radiusM: 0 },
    ]) {
      expect(() => h.setGround(bad)).toThrow(RangeError);
    }
    expect(h.uniforms.atmHazeGround.value.toArray()).toEqual([0, 1, 0, 5]);
  });
});

describe('AtmosphereHaze.setSkyBalance (the sky balance reaches the haze)', () => {
  // WHY: the haze fades the distance toward the sky in the view direction.
  // When the visible sky takes a balance (SkyAtmosphere.setSkyBalance) the
  // haze must take the same gain, or the distance fades toward the sky the
  // model drew rather than the one on screen, and a seam shows.
  it('is neutral by default, and a set gain is kept and shown', () => {
    const h = haze();
    expect(h.uniforms.atmHazeSkyBalance.value.toArray()).toEqual([1, 1, 1]);
    expect(h.skyBalance).toBeNull();
    h.setSkyBalance([0.8, 1, 1.2]);
    expect(h.uniforms.atmHazeSkyBalance.value.toArray()).toEqual([0.8, 1, 1.2]);
    expect(h.skyBalance).toEqual([0.8, 1, 1.2]);
    h.setSkyBalance(null);
    expect(h.uniforms.atmHazeSkyBalance.value.toArray()).toEqual([1, 1, 1]);
    expect(h.skyBalance).toBeNull();
  });

  // WHY: a sync copies the atmosphere's state (a sun move, an exposure
  // change); the balance is the app's, so a sync must not drop it, and a
  // patched material must read the haze's own uniform object, or a later
  // setSkyBalance would never reach a material compiled before it.
  it('survives a sync, and reaches patched materials through shared uniforms', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const shader = compile(material, 'standard');
    h.setSkyBalance([0.8, 1, 1.2]);
    h.sync({ sharedUniforms: sharedUniforms(), visibilityKm: 20 });
    expect(shader.uniforms.atmHazeSkyBalance).toBe(
      h.uniforms.atmHazeSkyBalance
    );
    // The same object, so the typed handle reads what the shader reads.
    expect(h.uniforms.atmHazeSkyBalance.value.toArray()).toEqual([0.8, 1, 1.2]);
  });

  it('applies to the sky lookup, and the veil replaces the balanced sky', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const f = compile(material, 'standard').fragmentShader;
    expect(
      f.indexOf(
        'atmHazeSky = atmHazeSky * atmHazeSkyBalance * (1.0 - atmHazeVeilOn * atmVeilWeight) + atmHazeVeil * atmVeilWeight;'
      )
    ).toBeGreaterThan(f.indexOf('vec3 atmHazeSky = texture2D('));
  });

  it('refuses a gain that is not three finite values of at least 0, changing nothing', () => {
    const h = haze();
    h.setSkyBalance([1.1, 1, 0.9]);
    for (const bad of [
      [Number.NaN, 1, 1],
      [1, -0.01, 1],
      [1, 1, Number.POSITIVE_INFINITY],
    ] as const) {
      expect(() => h.setSkyBalance(bad)).toThrow(RangeError);
    }
    expect(h.skyBalance).toEqual([1.1, 1, 0.9]);
  });
});

type TextureImage = { width?: number; height?: number } | null | undefined;
/** A texture's size as text, for the uniform snapshot. */
const textureSize = (image: TextureImage) =>
  `texture ${image?.width ?? '?'}x${image?.height ?? '?'}`;

describe('the haze without the mean density along the view (the default)', () => {
  /** The uniform values as plain data: vectors as arrays, textures by kind. */
  const uniformValues = (h: AtmosphereHaze) =>
    Object.fromEntries(
      Object.entries(h.uniforms).map(([name, { value }]) => [
        name,
        value instanceof THREE.Vector3 || value instanceof THREE.Vector4
          ? value.toArray()
          : value instanceof THREE.Texture
            ? textureSize(value.image as TextureImage)
            : value,
      ])
    );

  // Why this test matters: other pages share this file and must draw exactly
  // what they drew before the option existed; the snapshot was recorded from
  // the haze before it had the option, so any change to the default shader
  // text or uniform set shows here.
  it('patches the same shader text and keeps the same uniforms as before', () => {
    const h = haze();
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    // Only the anchors the patch hooks, so the snapshot is the haze's own
    // GLSL and a three upgrade that changes its ShaderLib leaves it alone.
    const shader = {
      vertexShader: '#include <fog_pars_vertex>\n#include <fog_vertex>',
      fragmentShader:
        '#include <fog_pars_fragment>\n#include <tonemapping_fragment>\n#include <fog_fragment>',
      uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toMatchSnapshot('vertex');
    expect(shader.fragmentShader).toMatchSnapshot('fragment');
    expect(uniformValues(h)).toMatchSnapshot('uniforms');
    expect(material.customProgramCacheKey()).toMatchSnapshot('cache key');
  });
});

/** The haze's own GLSL: a shader of only the anchors the patch hooks. */
function hazeGlsl(material: THREE.Material) {
  const shader = {
    vertexShader: '#include <fog_pars_vertex>\n#include <fog_vertex>',
    fragmentShader:
      '#include <fog_pars_fragment>\n#include <tonemapping_fragment>\n#include <fog_fragment>',
    uniforms: {},
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

/** The mean extinction along a straight climb from a to b (km), by sum. */
function summedMean(a: number, b: number, mie: number, steps = 20000) {
  const sum = [0, 0, 0];
  for (let i = 0; i < steps; i += 1) {
    const e = mediumAt(a + ((b - a) * (i + 0.5)) / steps, mie).extinction;
    for (let c = 0; c < 3; c += 1) sum[c]! += e[c]! / steps;
  }
  return sum;
}

describe('the mean density along the view (the option)', () => {
  const mie = mieExtinctionForVisibility(45);
  const R = EARTH_ATMOSPHERE.groundRadiusKm * 1000;

  // Why this test matters: the closed forms replace a march through the air
  // per pixel; were one of them off (a sign, a scale height swapped), the
  // haze along a steep view would be wrong while a level view still looked
  // right. A plain sum of the model's own medium is the reference.
  it('is the mean of the medium between the two heights, for every pair of heights', () => {
    const heights = [0, 0.5, 2, 9, 20, 30, 45, 80];
    for (const a of heights) {
      for (const b of heights) {
        if (a === b) continue;
        const mean = hazeMeanExtinction(a, b, mie);
        const summed = summedMean(a, b, mie);
        for (let c = 0; c < 3; c += 1) {
          expect(Math.abs(mean[c]! - summed[c]!)).toBeLessThan(
            1e-5 * summed[c]!
          );
        }
      }
    }
  });

  // Why this test matters: a level line of sight must keep today's haze
  // exactly, and the level case is where the closed form divides by the
  // rise: it must return the density at the point, never NaN or Infinity.
  it('gives the density at the point for a level line, without dividing by zero', () => {
    for (const h of [0, 1.2, 8, 25, 99]) {
      expect(hazeMeanDensity(h, h, 8)).toBe(Math.exp(-h / 8));
      expect(hazeMeanDensity(h, h + HAZE_LEVEL_KM / 2, 1.2)).toBe(
        Math.exp(-h / 1.2)
      );
      expect(hazeMeanOzone(h, h)).toBe(
        Math.max(
          0,
          1 -
            Math.abs(h - EARTH_ATMOSPHERE.ozoneCentreKm) /
              EARTH_ATMOSPHERE.ozoneHalfWidthKm
        )
      );
      const level = hazeMeanExtinction(h, h, mie);
      const { extinction } = mediumAt(h, mie);
      level.forEach((v, c) => expect(v).toBeCloseTo(extinction[c]!, 12));
    }
    // Just past the level band the closed form takes over without a step:
    // over so short a way the mean is the density half way.
    const rise = HAZE_LEVEL_KM * 1.01;
    const past = hazeMeanDensity(2, 2 + rise, 1.2);
    expect(past).toBeCloseTo(Math.exp(-(2 + rise / 2) / 1.2), 7);
  });

  // Why this test matters: the ozone layer is a tent, not an exponential;
  // its mean must follow it through the peak and outside it.
  it('averages the ozone tent, through its peak and outside it', () => {
    const tent = (h: number) =>
      Math.max(
        0,
        1 -
          Math.abs(h - EARTH_ATMOSPHERE.ozoneCentreKm) /
            EARTH_ATMOSPHERE.ozoneHalfWidthKm
      );
    for (const [a, b] of [
      [0, 50],
      [20, 30],
      [30, 12],
      [0, 5],
      [45, 60],
    ] as const) {
      let sum = 0;
      for (let i = 0; i < 20000; i += 1)
        sum += tent(a + ((b - a) * (i + 0.5)) / 20000) / 20000;
      expect(hazeMeanOzone(a, b)).toBeCloseTo(sum, 6);
    }
  });

  // Why this test matters: looking down from high up, the line of sight runs
  // into ever thicker air, so it takes more haze than the camera's own thin
  // air gives (which is what turned the land green from about 10 km); looking
  // up from the ground it takes less than the ground's air gives.
  it('gives more haze looking down from 20 km and less looking up to it', () => {
    const mean = hazeMeanExtinction(20, 0, mie);
    const high = mediumAt(20, mie).extinction;
    const low = mediumAt(0, mie).extinction;
    for (let c = 0; c < 3; c += 1) {
      expect(mean[c]! / high[c]!).toBeGreaterThan(2);
      expect(mean[c]! / low[c]!).toBeLessThan(0.5);
    }
  });

  // Why this test matters: the ground cut takes the camera's true height
  // (the ground's height), while the synced observer is the sky's, rounded
  // in steps. Started from the rounded height, a ray straight down to the
  // ground ended hundreds of metres above it, and the land's haze jumped at
  // every step as the camera climbed.
  it('starts the mean at the ground height when a ground is set', () => {
    expect(hazeAlongViewStartKm(10000, 10.25)).toBe(10);
    expect(hazeAlongViewStartKm(0, 10.25)).toBe(10.25);
    expect(hazeAlongViewStartKm(0, -0.1)).toBe(0);
    // Straight down from the true height, the way ends at the ground.
    expect(
      hazeAlongViewStartKm(10000, 10.25) + hazeRiseM(-1, 10000, 10000, R) / 1000
    ).toBeCloseTo(0, 9);
  });

  // Why this test matters: the end of the way lies above or below the camera
  // by the round ground's curve too; a level ray climbs slowly away from it,
  // and a ray straight down falls by its whole length. Written as a quotient,
  // the Earth radius cancels without losing the metres.
  it('finds the height gained along a ray above a round ground', () => {
    expect(hazeRiseM(-1, 20000, 20000, R)).toBeCloseTo(-20000, 6);
    expect(hazeRiseM(1, 500, 0, R)).toBeCloseTo(500, 6);
    expect(hazeRiseM(0, 0, 20000, R)).toBe(0);
    const level = hazeRiseM(0, 100000, 10000, R);
    const exact = Math.hypot(R + 10000, 100000) - (R + 10000);
    expect(level).toBeCloseTo(exact, 6);
    // A level ray of 1 km rises by far less than the level band.
    expect(hazeRiseM(0, 1000, 10000, R)).toBeLessThan(HAZE_LEVEL_KM * 1000);
  });

  // Why this test matters: the option is compiled into the shader; its
  // runtime switch is a uniform, so the globe frame and the city's own frame
  // can share one program. A haze without the option must refuse the switch
  // rather than ignore it.
  it('adds its uniform and switch only with the option', () => {
    const on = new AtmosphereHaze({ visibilityKm: 45, alongView: true });
    expect(on.uniforms.atmHazeAlongView?.value).toBe(1);
    on.setAlongView(false);
    expect(on.uniforms.atmHazeAlongView?.value).toBe(0);
    on.setAlongView(true);
    expect(on.uniforms.atmHazeAlongView?.value).toBe(1);
    const off = haze();
    expect('atmHazeAlongView' in off.uniforms).toBe(false);
    expect(() => off.setAlongView(true)).toThrow(/alongView/);
    // The density scale reaches the mean too, now and later.
    expect(on.uniforms.atmHazeAlongScale?.value).toBe(1);
    on.setDensityScale(0.4);
    expect(on.uniforms.atmHazeAlongScale?.value).toBe(0.4);
    expect('atmHazeAlongScale' in off.uniforms).toBe(false);
  });

  // Why this test matters: a program with the option must not share a cache
  // key with one without it, or three would draw one with the other's shader.
  it('has a program key of its own', () => {
    const on = new AtmosphereHaze({ visibilityKm: 45, alongView: true });
    const material = new THREE.MeshStandardMaterial();
    on.apply(material);
    const plain = new THREE.MeshStandardMaterial();
    haze().apply(plain);
    expect(material.customProgramCacheKey()).not.toBe(
      plain.customProgramCacheKey()
    );
  });

  /** The more than once scattered light by height, for one sun. */
  function multipleTable(visibilityKm: number, sunCosZenith: number) {
    const heights = [0, 2, 8, 24, 90];
    const values = heights.map(
      (km) =>
        multiScattering(R / 1000 + km + 0.001, sunCosZenith, { visibilityKm })
          .psi
    );
    return (radiusKm: number): Rgb => {
      const km = Math.min(89.9, Math.max(0, radiusKm - R / 1000));
      const i = heights.findIndex((_, k) => km < heights[k + 1]!);
      const f = (km - heights[i]!) / (heights[i + 1]! - heights[i]!);
      return [0, 1, 2].map(
        (c) => values[i]![c]! * (1 - f) + values[i + 1]![c]! * f
      ) as unknown as Rgb;
    };
  }

  /** The haze's colour as a sum of 100 steps of the full model. */
  function summedLight(
    ray: Parameters<typeof hazeAlongViewLight>[0],
    air: Parameters<typeof hazeAlongViewLight>[1]
  ): number[] {
    const steps = 100;
    const dt = ray.wayKm / steps;
    const r0 = R / 1000 + ray.fromKm;
    const g = EARTH_ATMOSPHERE.miePhaseG;
    const light = [0, 0, 0];
    const through = [1, 1, 1];
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) * dt;
      const r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * t * ray.up);
      const mu = (r0 * ray.sunUp + t * ray.sunCos) / r;
      const m = mediumAt(Math.max(0, r - R / 1000), air.mieExtinctionPerKm);
      const sun = air.sun(Math.max(r, R / 1000 + 0.001), mu);
      const multiple = air.multiple(r, mu);
      for (let c = 0; c < 3; c++) {
        const rayleigh = m.rayleighScattering[c]!;
        const source =
          sun[c]! *
            (rayleigh * rayleighPhase(ray.sunCos) +
              m.mieScattering * miePhase(ray.sunCos, g)) +
          multiple[c]! * (rayleigh + m.mieScattering);
        const kept = Math.exp(-m.extinction[c]! * dt);
        light[c]! += (through[c]! * source * (1 - kept)) / m.extinction[c]!;
        through[c]! *= kept;
      }
    }
    return light.map((l, c) => l / (1 - through[c]!));
  }

  /** The air of the model for one visibility and sun height. */
  function modelAir(visibilityKm: number, sunUp: number) {
    return {
      mieExtinctionPerKm: mieExtinctionForVisibility(visibilityKm),
      densityScale: 1,
      sun: (radiusKm: number, sunCosZenith: number) =>
        transmittanceToTop(radiusKm, sunCosZenith, { visibilityKm }),
      multiple: multipleTable(visibilityKm, sunUp),
    };
  }

  /**
   * Lines of sight from low and high places, on three sides of the sun: to
   * the ground, half of the way there, and up. `high` marks the steep ones
   * from 23 km.
   */
  function* linesOfSight(sunUp: number) {
    for (const azimuth of [0, Math.PI / 2, Math.PI]) {
      for (const fromKm of [0.3, 3, 10, 23]) {
        const dip = Math.acos(R / 1000 / (R / 1000 + fromKm));
        for (const [below, part] of [
          [0.05, 1],
          [0.2, 1],
          [0.2, 0.5],
          [0.9, 1],
          [-0.1, 1],
        ] as const) {
          const up = -Math.sin(dip + below);
          const toGround = hazeGroundDistance(-up, fromKm * 1000, R) / 1000;
          const wayKm = Number.isFinite(toGround) ? toGround * part : 20;
          const sunCos =
            up * sunUp +
            Math.sqrt((1 - up * up) * (1 - sunUp * sunUp)) * Math.cos(azimuth);
          const high = fromKm === 23 && below === 0.9;
          yield { ray: { up, sunUp, sunCos, fromKm, wayKm }, azimuth, high };
        }
      }
    }
  }

  // Why this test matters: this is the colour of all far land in the world
  // view. The sky at the camera's height stood in for it, and from 10 km up
  // that sky is thin, saturated blue: the land under it turned blue like
  // water. The colour must be the light of the air BETWEEN the camera and the
  // land, over the visibilities the weather gives, low and high suns, both
  // sides of the sun, and rays that end on the ground, before it or go up.
  it('has the colour of the light scattered along the way', () => {
    const errors: number[] = [];
    let skyErrors = 0;
    // The table of the light scattered more than once is the slow part, so
    // the ends of both ranges and the middle, not every pair.
    for (const [visibilityKm, sunDeg] of [
      [9, 5],
      [9, 45],
      [20, 12],
      [45, 5],
      [45, 45],
    ] as const) {
      const sunUp = Math.sin((sunDeg * Math.PI) / 180);
      const air = modelAir(visibilityKm, sunUp);
      for (const { ray, azimuth, high } of linesOfSight(sunUp)) {
        const right = summedLight(ray, air);
        hazeAlongViewLight(ray, air).forEach((v, c) =>
          errors.push(Math.abs(Math.log2(v / right[c]!)))
        );
        if (!high) continue;
        const sky = skyRadiance(
          R / 1000 + ray.fromKm,
          Math.acos(EARTH_ATMOSPHERE.horizonClampDirY),
          azimuth,
          sunUp,
          { visibilityKm },
          air.multiple
        );
        skyErrors = Math.max(
          skyErrors,
          Math.abs(Math.log2(sky[0] / right[0]!))
        );
      }
    }
    errors.sort((a, b) => a - b);
    expect(errors[Math.floor(errors.length * 0.95)]).toBeLessThan(0.12);
    expect(errors.at(-1)).toBeLessThan(0.6);
    // What stood in its place, for scale: whole stops off.
    expect(skyErrors).toBeGreaterThan(2);
  });

  // Why this test matters: the colour is light over share, and a way of no
  // length or an air of no density has neither. The far fade and the rim still
  // turn the ground into that colour at full strength, so it must be the one
  // of a very short way or a very thin air, not black.
  it('keeps its colour without a way or without air', () => {
    const air = modelAir(20, 0.2);
    const ray = { up: -0.5, sunUp: 0.2, sunCos: 0.1, fromKm: 10, wayKm: 15 };
    const expectNear = (value: Rgb, wanted: Rgb) => {
      for (const c of [0, 1, 2]) {
        expect(wanted[c]).toBeGreaterThan(0);
        expect(value[c]! / wanted[c]!).toBeCloseTo(1, 1);
      }
    };
    expectNear(
      hazeAlongViewLight(ray, { ...air, densityScale: 0 }),
      hazeAlongViewLight(ray, { ...air, densityScale: 0.01 })
    );
    expectNear(
      hazeAlongViewLight({ ...ray, wayKm: 0 }, air),
      hazeAlongViewLight({ ...ray, wayKm: 0.01 }, air)
    );
  });

  // Why this test matters: far above the air the density is 0 in the numbers
  // too, and a quotient of two zeros would spoil the whole way's colour.
  it('stays finite from far above the air', () => {
    const ray = { up: -1, sunUp: 0.2, sunCos: 0.1, fromKm: 10_000 };
    const light = hazeAlongViewLight(
      { ...ray, wayKm: 10_000 },
      modelAir(20, 0.2)
    );
    expect(light.every((v) => Number.isFinite(v) && v > 0)).toBe(true);
  });

  // Why this test matters: the tables exist only in the sky's own WebGL
  // context. In fog mode (AR, another context) they must be out of the
  // shader's reach, as the sky view is; and a haze without the option must
  // not take two texture units it never reads.
  it('binds the two light tables with the option, and none in fog mode', () => {
    const source = sharedUniforms();
    const on = new AtmosphereHaze({ visibilityKm: 45, alongView: true });
    const tables = () => [
      on.uniforms.atmHazeTransmittanceLut?.value as unknown,
      on.uniforms.atmHazeMultiScatteringLut?.value as unknown,
    ];
    const neutral = on.uniforms.atmHazeSkyView.value;
    expect(tables()).toEqual([neutral, neutral]);
    on.sync({ sharedUniforms: source, visibilityKm: 45 });
    expect(tables()[0]).toBe(source.atmTransmittanceLut.value);
    expect(tables()[1]).toBe(source.atmMultiScatteringLut.value);
    on.setMode('fog');
    expect(tables()[0]).toBe(neutral);
    expect(tables()[1]).toBe(neutral);
    const off = haze();
    expect('atmHazeTransmittanceLut' in off.uniforms).toBe(false);
    expect('atmHazeMultiScatteringLut' in off.uniforms).toBe(false);
  });

  /** Smooth stand-ins for the two tables, one value per channel. */
  const TABLES = {
    sun: (r: number, mu: number): Rgb => [
      0.9 * Math.exp(-0.1 / (mu + 0.3)),
      0.7 + 0.001 * (r - R / 1000),
      0.4 + 0.1 * mu,
    ],
    multiple: (r: number, mu: number): Rgb => [
      0.02 + 0.01 * mu,
      0.03,
      0.05 * Math.exp(-(r - R / 1000) / 9),
    ],
  };

  /**
   * What the shader's own text keeps of the ground's colour and the colour it
   * adds, per channel, and how often it read the sky view: the lines of the
   * sky's colour and those from the way to the keep, run as JavaScript.
   * The text is scalar or works per channel, so it runs once per channel with
   * the types taken off; text that no longer does so fails to run, and so
   * fails the test.
   */
  function shaderHaze(h: AtmosphereHaze, viewDir: THREE.Vector3, wayM: number) {
    const material = new THREE.MeshStandardMaterial();
    h.apply(material);
    const text = hazeGlsl(material).fragmentShader;
    // The sky's colour starts with its direction, or with a bare declaration.
    const skyFrom = text.search(/vec3 (?:atmDir =|atmHazeSky;)/);
    const skyEnd = text.indexOf('#ifdef FOG_EXP2');
    expect(skyFrom).toBeGreaterThan(-1);
    expect(skyEnd).toBeGreaterThan(skyFrom);
    const wayFrom = text.indexOf('float atmHazeWay =');
    const keepEnd = text.indexOf(';', text.indexOf('vec3 atmHazeKeep =')) + 1;
    expect(wayFrom).toBeGreaterThan(-1);
    expect(keepEnd).toBeGreaterThan(wayFrom);
    const constants = text.match(/^const (?:float|vec3) ATM_\w+ = .*;$/gm)!;
    const functions =
      text.match(/^(?:float|vec3) atmHaze\w+\([^)]*\) \{[^]*?^\}/gm) ?? [];
    const js = [
      ...constants.filter((line) => !line.includes('PI')),
      ...functions.map((f) =>
        f.replace(
          /^\w+ (\w+)\(([^)]*)\)/,
          (_, name: string, args: string) =>
            `function ${name}(${args.replace(/float /g, '')})`
        )
      ),
      text.slice(skyFrom, skyEnd),
      text.slice(wayFrom, keepEnd),
      'return [atmHazeKeep, atmHazeSky];',
    ]
      .join('\n')
      .replace(/const (?:float|vec3) /g, 'const ')
      .replace(
        /^(\s*(?:if \([^\n]*\) )?)(?:float|vec3) (?=\w+(?: =|;))/gm,
        '$1let '
      )
      .replace(/for \(float /g, 'for (let ');
    let skyReads = 0;
    const perPixel = [0, 1, 2].map((channel) => {
      const perChannel = (value: unknown) =>
        value instanceof THREE.Vector3 ? value.getComponent(channel) : value;
      const ground = h.uniforms.atmHazeGround.value;
      const scope: Record<string, unknown> = {
        ...Object.fromEntries(
          Object.entries(h.uniforms).map(([name, { value }]) => [
            name,
            perChannel(value),
          ])
        ),
        // Whole vectors: the text takes their dot products.
        atmSunDirection: h.uniforms.atmSunDirection.value,
        atmHazeGround: {
          xyz: new THREE.Vector3(ground.x, ground.y, ground.z),
          w: ground.w,
        },
        atmViewDir: viewDir,
        vAtmViewPosition: viewDir.clone().multiplyScalar(wayM),
        atmBoundary: 0.25,
        atmHorizonClampedDir: (dir: THREE.Vector3) => dir,
        atmSkyViewUv: () => undefined,
        atmHorizonVeilWeight: () => 0.5,
        texture2D: (map: unknown) => {
          expect(map).toBe(h.uniforms.atmHazeSkyView.value);
          skyReads += 1;
          return { rgb: SKY_AT_CAMERA };
        },
        atmRayleighPhase: rayleighPhase,
        atmMiePhase: (cos: number) => miePhase(cos, EARTH_ATMOSPHERE.miePhaseG),
        atmSampleTransmittance: (_: unknown, r: number, mu: number) =>
          TABLES.sun(r, mu)[channel],
        atmSampleMultiScattering: (_: unknown, r: number, mu: number) =>
          1000 * TABLES.multiple(r, mu)[channel]!,
        vec3: (...v: number[]) => (v.length === 1 ? v[0] : v[channel]),
        dot: (a: THREE.Vector3, b: THREE.Vector3) => a.dot(b),
        length: (a: THREE.Vector3) => a.length(),
        clamp: (x: number, lo: number, hi: number) =>
          Math.min(hi, Math.max(lo, x)),
        abs: Math.abs,
        exp: Math.exp,
        max: Math.max,
        min: Math.min,
        sqrt: Math.sqrt,
      };
      // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- the shader's own text, its types taken off above
      return new Function(...Object.keys(scope), js)(
        ...Object.values(scope)
      ) as [number, number];
    });
    return {
      keep: perPixel.map(([keep]) => keep),
      colour: perPixel.map(([, colour]) => colour),
      skyReads: skyReads / perPixel.length,
    };
  }
  const SKY_AT_CAMERA = 0.123;

  // Why this test matters: the twins are tested against the model, the picture
  // comes from the shader. Checking the shader's text for a few names let its
  // formula be changed (a sign, a swapped height, a lost clamp) with every
  // test green; here the text itself must give the twins' numbers.
  it('gives in the shader text what the TypeScript twins give', () => {
    const observerKm = 10.25;
    const source = sharedUniforms();
    source.atmMieExtinction.value = mieExtinctionForVisibility(20);
    source.atmObserverRadius.value =
      EARTH_ATMOSPHERE.groundRadiusKm + observerKm;
    source.atmRadianceToScene.value = 0.002;
    source.atmSunDirection.value.set(0.6, 0.48, 0.64);
    const make = (alongView: boolean) => {
      const h = new AtmosphereHaze({
        visibilityKm: 45,
        densityScale: 0.7,
        alongView,
      });
      h.sync({ sharedUniforms: source, visibilityKm: 20 });
      h.setSkyBalance([1.1, 0.9, 0.8]);
      h.setVeil([0.3, 0.2, 0.1], 0.6, 30);
      return h;
    };
    const along = make(true);
    const off = make(true);
    off.setAlongView(false);
    const plain = make(false);
    const atCamera = hazeExtinctionPerMetre(20, observerKm);
    let cut = 0;
    for (const groundM of [0, 900, 10_000, 30_000]) {
      for (const up of [-1, -0.4, -0.06, 0, 0.3, 1]) {
        for (const lengthM of [0.5, 4000, 60_000, 250_000]) {
          const dir = new THREE.Vector3(Math.sqrt(1 - up * up), up, 0);
          for (const h of [along, off, plain]) {
            h.setGround({
              up: { x: 0, y: 1, z: 0 },
              heightM: groundM,
              radiusM: R,
            });
          }
          const toGround =
            groundM > 0 ? hazeGroundDistance(-up, groundM, R) : Infinity;
          const way = Math.min(lengthM, toGround);
          if (way < lengthM) cut += 1;
          const h0 = hazeAlongViewStartKm(groundM, observerKm);
          const rise = hazeRiseM(up, way, h0 * 1000, R) / 1000;
          const mean = hazeMeanExtinction(
            h0,
            Math.max(0, h0 + rise),
            mieExtinctionForVisibility(20)
          );
          const keep = (perM: readonly number[]) =>
            hazeTransmittance(way, [
              0.7 * perM[0]!,
              0.7 * perM[1]!,
              0.7 * perM[2]!,
            ]).map((v) => v * 0.75);
          const at = `ground ${groundM}, up ${up}, ${lengthM} m`;
          const near = (values: readonly number[]) =>
            values.map((v) => expect.closeTo(v, 9) as number);
          const light = hazeAlongViewLight(
            {
              up,
              sunUp: 0.48,
              sunCos: dir.dot(source.atmSunDirection.value),
              fromKm: h0,
              wayKm: way / 1000,
            },
            {
              mieExtinctionPerKm: mieExtinctionForVisibility(20),
              densityScale: 0.7,
              ...TABLES,
            }
          );
          // The sky balance and the veil lie over either colour.
          const covered = (radiance: readonly number[]) =>
            radiance.map(
              (v, c) =>
                v * 0.002 * [1.1, 0.9, 0.8][c]! * (1 - 0.6 * 0.5) +
                [0.3, 0.2, 0.1][c]! * 0.5
            );
          const colour = covered(light.map((v) => 1000 * v));
          const shown = shaderHaze(along, dir, lengthM);
          expect(shown.keep, at).toEqual(near(keep(mean.map((v) => v / 1000))));
          expect(shown.colour, at).toEqual(
            colour.map((v) => expect.closeTo(v, 7) as number)
          );
          for (const h of [off, plain]) {
            const before = shaderHaze(h, dir, lengthM);
            expect(before.keep, at).toEqual(near(keep(atCamera)));
            expect(before.colour, at).toEqual(
              near(covered(Array<number>(3).fill(SKY_AT_CAMERA)))
            );
          }
        }
      }
    }
    expect(cut).toBeGreaterThan(5);
  });

  // Why this test matters: with the light along the view the sky at the
  // camera's height is not drawn, and a read of its table is a cost in every
  // pixel of the ground on a phone. Switched off, it is the colour.
  it('reads the sky view only where its colour is drawn', () => {
    const readsOf = (alongView: boolean, on: boolean) => {
      const h = new AtmosphereHaze({ visibilityKm: 20, alongView });
      h.sync({ sharedUniforms: sharedUniforms(), visibilityKm: 20 });
      if (alongView) h.setAlongView(on);
      return shaderHaze(h, new THREE.Vector3(0.8, -0.6, 0), 15_000).skyReads;
    };
    expect(readsOf(true, true)).toBe(0);
    expect(readsOf(true, false)).toBe(1);
    expect(readsOf(false, false)).toBe(1);
  });

  // Why this test matters: the shader's fade goes to this colour whatever the
  // density is, so a density of 0 must not draw the far ground black.
  it('fades to a lit colour in the shader text at density 0', () => {
    const source = sharedUniforms();
    source.atmMieExtinction.value = mieExtinctionForVisibility(20);
    source.atmObserverRadius.value = EARTH_ATMOSPHERE.groundRadiusKm + 10;
    source.atmSunDirection.value.set(0.6, 0.48, 0.64);
    const h = new AtmosphereHaze({ visibilityKm: 20, alongView: true });
    h.sync({ sharedUniforms: source, visibilityKm: 20 });
    const dir = new THREE.Vector3(0.8, -0.6, 0);
    const at = (densityScale: number) => {
      h.setDensityScale(densityScale);
      return shaderHaze(h, dir, 15_000);
    };
    const thin = at(0.01).colour;
    const none = at(0);
    expect(none.keep).toEqual([0.75, 0.75, 0.75]);
    for (const c of [0, 1, 2]) {
      expect(thin[c]).toBeGreaterThan(0);
      expect(none.colour[c]! / thin[c]!).toBeCloseTo(1, 1);
    }
  });

  // Why this test matters: the air at the camera is one value for the whole
  // frame. Worked out per pixel it costs its exponentials everywhere; written
  // as the mean between two equal heights, the D3D compiler folds the dead
  // sloped branch into a divide by the constant zero and logs an X4008
  // warning for every program that holds the haze.
  it('does not work out the air at the camera per pixel', () => {
    const material = new THREE.MeshStandardMaterial();
    new AtmosphereHaze({ visibilityKm: 45, alongView: true }).apply(material);
    const { fragmentShader } = hazeGlsl(material);
    expect(fragmentShader.match(/atmHazeMeanExtinction\(/g)).toHaveLength(2);
    expect(fragmentShader).not.toContain('atmHazeExtinctionAt');
    expect(fragmentShader).not.toMatch(/atmHazeMeanExtinction\((\w+), \1\)/);
  });
});

describe('the drawn sky for a material that mirrors it', () => {
  // Why this test matters: the baked environment has neither the veil nor,
  // under a globe, the sky on screen. Water that mirrored it was dark below a
  // pale horizon. The other materials keep their program text.
  it('is declared for a material that asked, and for no other', () => {
    const plain = new THREE.MeshStandardMaterial();
    const mirror = new THREE.MeshStandardMaterial();
    mirror.userData['atmosphereHazeSky'] = true;
    const h = haze();
    h.apply(plain);
    h.apply(mirror);
    const asked = hazeGlsl(mirror).fragmentShader;
    expect(hazeGlsl(plain).fragmentShader).not.toContain('atmHazeDrawnSky');
    expect(asked).toContain('#define ATM_HAZE_DRAWN_SKY');
    // Declared after the uniforms and the functions it reads.
    const at = asked.indexOf('vec3 atmHazeDrawnSky(vec3 dir)');
    expect(at).toBeGreaterThan(asked.indexOf('uniform float atmHazeVeilRise'));
    expect(at).toBeGreaterThan(asked.indexOf('float atmHorizonVeilWeight('));
    expect(at).toBeGreaterThan(asked.indexOf('vec3 atmHorizonClampedDir('));
  });

  // Why this test matters: painted water far out is dark under a low, bright sky,
  // while the waves in front of it mirror that sky. Under the haze, or the haze
  // itself would be mirrored over.
  it('is mirrored by the painted water of a material that names it', () => {
    const plain = new THREE.MeshStandardMaterial();
    const mirror = new THREE.MeshStandardMaterial();
    mirror.userData['atmosphereHazeSky'] = true;
    const h = haze();
    h.apply(plain);
    h.apply(mirror);
    const { fragmentShader } = hazeGlsl(mirror);
    const at = fragmentShader.indexOf('defined(ATM_HAZE_WATER)');
    expect(at).toBeGreaterThan(fragmentShader.indexOf('vec3 atmHazeDrawnSky'));
    expect(at).toBeLessThan(fragmentShader.indexOf('vec3 atmHazeKeep'));
    expect(hazeGlsl(plain).fragmentShader).not.toContain('ATM_HAZE_WATER');
  });

  // Why this test matters: a program shared by both would lack the function,
  // or carry it where nobody reads it, by the order of the first draws.
  it('has a program of its own', () => {
    const plain = new THREE.MeshStandardMaterial();
    const mirror = new THREE.MeshStandardMaterial();
    mirror.userData['atmosphereHazeSky'] = true;
    const h = haze();
    h.apply(plain);
    h.apply(mirror);
    expect(mirror.customProgramCacheKey()).not.toBe(
      plain.customProgramCacheKey()
    );
  });
});
