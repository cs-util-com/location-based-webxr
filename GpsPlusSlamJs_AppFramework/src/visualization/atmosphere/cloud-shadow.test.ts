/**
 * Tests for the cloud shadow patch.
 *
 * Why this file matters: the patch is injected into three.js's OWN lit
 * programs, where every failure is silent: a lost anchor leaves the scene
 * without cloud shadows, a replaced hook drops the water's or the catalog's
 * own patch, an unchanged program key makes different materials share one
 * program, and a second copy of the text (with the haze chained in either
 * order) is a compile error three only logs. The shaders here are three's
 * real ShaderLib sources, not fixtures; the look-dev smoke compiles and
 * draws them.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { AtmosphereHaze } from './atmosphere-haze.js';
import type { AtmosphereUniforms } from './atmosphere-luts.js';
import { CloudShadow, CloudShadowAnchorError } from './cloud-shadow.js';
import { cloudCoverThresholds } from './cloud-coverage.js';

function compileWith(
  material: THREE.Material,
  lib: keyof typeof THREE.ShaderLib
) {
  const source = THREE.ShaderLib[lib];
  const shader = {
    vertexShader: source.vertexShader,
    fragmentShader: source.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(source.uniforms),
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

const count = (text: string, needle: string) => text.split(needle).length - 1;

function atmosphereSource() {
  return {
    cloudUniforms: {
      atmCloudTexture: { value: new THREE.Texture() },
      atmCloudThreshold: { value: 0.61 },
      atmCloudOffset: { value: new THREE.Vector2(0.2, 0.3) },
    },
  };
}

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

describe('CloudShadow.apply', () => {
  // Every lit family has three's light loop and its anchor.
  it.each([
    ['standard', () => new THREE.MeshStandardMaterial()],
    ['physical', () => new THREE.MeshPhysicalMaterial()],
    ['lambert', () => new THREE.MeshLambertMaterial()],
    ['phong', () => new THREE.MeshPhongMaterial()],
    ['toon', () => new THREE.MeshToonMaterial()],
  ] as const)('patches three’s real %s shader', (lib, make) => {
    const material = make();
    new CloudShadow().apply(material);
    const shader = compileWith(material, lib);
    const f = shader.fragmentShader;
    // Wrapped after every declaration (Lambert, Phong and Toon declare
    // vViewPosition after the light declarations: the first cut, placed
    // right after them, failed to compile there on the GPU), then renamed,
    // so three's own light loop (untouched, still an include) calls it.
    const pars = f.indexOf('#include <lights_pars_begin>');
    const viewPosition = f.lastIndexOf('varying vec3 vViewPosition;');
    const main = f.indexOf('void main() {');
    const wrapper = f.indexOf('void atmShadowCloudLightInfo(');
    const define = f.indexOf(
      '#define getDirectionalLightInfo atmShadowCloudLightInfo'
    );
    expect(pars).toBeGreaterThan(0);
    expect(wrapper).toBeGreaterThan(pars);
    expect(define).toBeGreaterThan(wrapper);
    // The material's own vViewPosition, where the chunk is still an include,
    // must come first: its pars include precedes main.
    const litPars = f.search(
      /#include <lights_(lambert|phong|toon|physical)_pars_fragment>/
    );
    expect(Math.max(viewPosition, litPars)).toBeLessThan(wrapper);
    expect(main).toBeGreaterThan(define);
    expect(f.indexOf('#include <lights_fragment_begin>')).toBeGreaterThan(
      define
    );
    // The wrapper calls three's function by its real name, before the rename.
    const body = f.slice(wrapper, define);
    expect(body).toContain('getDirectionalLightInfo(directionalLight, light);');
    // Each light along its OWN direction, from the fragment's world point.
    expect(body).toContain('(vec4(light.direction, 0.0) * viewMatrix).xyz');
    expect(body).toContain(
      'cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz'
    );
    expect(shader.uniforms.atmShadowCloudOffset).toBeDefined();
  });

  // three's program cache key: materials with different inner patches must
  // not share a program, and the patch must be named in the key.
  it('chains the previous hook and keeps its identity in the program key', () => {
    const calls: string[] = [];
    const a = new THREE.MeshStandardMaterial();
    a.onBeforeCompile = () => calls.push('a');
    a.customProgramCacheKey = () => 'inner-a';
    const b = new THREE.MeshStandardMaterial();
    b.onBeforeCompile = () => calls.push('b');
    const shadow = new CloudShadow();
    shadow.apply(a);
    shadow.apply(b);
    compileWith(a, 'standard');
    compileWith(b, 'standard');
    expect(calls).toEqual(['a', 'b']);
    expect(a.customProgramCacheKey()).toBe('inner-a|cloud-shadow');
    expect(b.customProgramCacheKey()).toContain('calls.push');
    expect(b.customProgramCacheKey()).toMatch(/\|cloud-shadow$/);
  });

  // The haze chains on top by design (it is applied last), and it wraps this
  // hook, so the ownership check must not compare hooks: a re-apply after the
  // haze is a no-op. In either order each patch's text appears exactly once.
  it.each(['shadow first', 'haze first'] as const)(
    'composes with the haze (%s), each text once',
    (order) => {
      const material = new THREE.MeshStandardMaterial();
      const shadow = new CloudShadow();
      const haze = new AtmosphereHaze({ visibilityKm: 45 });
      haze.sync({ sharedUniforms: sharedUniforms(), visibilityKm: 45 });
      if (order === 'shadow first') {
        shadow.apply(material);
        haze.apply(material);
      } else {
        haze.apply(material);
        shadow.apply(material);
        haze.apply(material); // the haze heals itself back on top
      }
      shadow.apply(material); // no-op: already patched
      const f = compileWith(material, 'standard').fragmentShader;
      expect(count(f, 'uniform float atmShadowCloudOn;')).toBe(1);
      expect(count(f, 'uniform float atmHazeMode;')).toBe(1);
      expect(count(f, '#define ATM_CLOUD_COLUMN_GLSL')).toBe(1);
      expect(material.customProgramCacheKey()).toContain('cloud-shadow');
      expect(material.customProgramCacheKey()).toContain('atmosphere-haze');
    }
  );

  it('refuses a material without a light loop, and one another CloudShadow owns', () => {
    expect(() =>
      new CloudShadow().apply(new THREE.MeshBasicMaterial())
    ).toThrow(TypeError);
    const material = new THREE.MeshStandardMaterial();
    new CloudShadow().apply(material);
    expect(() => new CloudShadow().apply(material)).toThrow(/another/);
  });

  // WHY (globe G1, 2026-10-18): an earlier hook may legally re-space the
  // fragment's main. 3d-tiles-renderer 0.5.3's overlay wrapper
  // (`wrapOverlaysMaterial`) replaces `void main(` with its declarations
  // followed by `void main(` and a line break, leaving `void main(\n ) {`.
  // The shadow, chained after it on a tile loaded with an overlay, threw
  // CloudShadowAnchorError in the render loop, which stops three's
  // animation loop for good: the globe lab froze with the OSM map on.
  it.each([
    ['the overlay wrapper', 'void main(\n\n\t\t\t) {'],
    ['a space before the brace', 'void main()  {'],
    ['a line break before the brace', 'void main()\n{'],
  ])('patches a main re-spaced by %s, once, before it', (_, respaced) => {
    const material = new THREE.MeshStandardMaterial();
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        `uniform float earlierHook;\n${respaced}`
      );
    };
    new CloudShadow().apply(material);
    const f = compileWith(material, 'standard').fragmentShader;
    expect(count(f, 'uniform float atmShadowCloudOn;')).toBe(1);
    expect(f.indexOf('uniform float earlierHook;')).toBeLessThan(
      f.indexOf('uniform float atmShadowCloudOn;')
    );
    expect(f.indexOf('uniform float atmShadowCloudOn;')).toBeLessThan(
      f.indexOf('void main()')
    );
    expect(count(f.replace(/\s+/g, ''), 'voidmain(){')).toBe(1);
  });

  // A three upgrade that renames the anchor must fail loudly, not leave a
  // scene quietly without cloud shadows.
  it('throws CloudShadowAnchorError when three’s anchor is gone', () => {
    const material = new THREE.MeshStandardMaterial();
    new CloudShadow().apply(material);
    const shader = {
      vertexShader: '',
      fragmentShader: 'void main() {}',
      uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    expect(() =>
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer)
    ).toThrow(CloudShadowAnchorError);
  });
});

describe('CloudShadow.applyToObject', () => {
  it('patches the lit materials under a root once, and leaves the others', () => {
    const root = new THREE.Group();
    const lit = new THREE.MeshStandardMaterial();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), lit));
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), lit));
    root.add(
      new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())
    );
    root.add(
      new THREE.Mesh(new THREE.BoxGeometry(), [
        new THREE.MeshLambertMaterial(),
        new THREE.ShaderMaterial(),
      ])
    );
    const shadow = new CloudShadow();
    expect(shadow.applyToObject(root)).toBe(2);
    expect(shadow.applyToObject(root)).toBe(0);
  });
});

describe('CloudShadow uniforms', () => {
  // The drift moves the atmosphere's offset in place: sharing the object
  // makes the shadows drift with the sky without a per-frame call. The
  // cover is a number and is copied at each sync.
  it('shares the texture and the drift offset, copies the threshold', () => {
    const source = atmosphereSource();
    const shadow = new CloudShadow();
    expect(shadow.uniforms.atmShadowCloudThreshold.value).toBe(2);
    shadow.sync(source);
    expect(shadow.uniforms.atmShadowCloudTexture.value).toBe(
      source.cloudUniforms.atmCloudTexture.value
    );
    expect(shadow.uniforms.atmShadowCloudOffset.value).toBe(
      source.cloudUniforms.atmCloudOffset.value
    );
    source.cloudUniforms.atmCloudOffset.value.x = 0.9;
    expect(shadow.uniforms.atmShadowCloudOffset.value.x).toBe(0.9);
    expect(shadow.uniforms.atmShadowCloudThreshold.value).toBe(0.61);
    source.cloudUniforms.atmCloudThreshold.value = 0.4;
    expect(shadow.uniforms.atmShadowCloudThreshold.value).toBe(0.61);
  });

  // WHY: a cloud's shadow on the ground must not depend on where the camera is.
  // An earlier fix weighted the column by how much of the cloud the sky DRAWS
  // from the camera, so with a low sun (the crossing ~22 km out, past the far
  // fade) every ground shadow vanished, and came back when the camera moved
  // toward the sun. The ground shadow is the column itself, the same from every
  // viewpoint.
  it('shades by the column alone, with no camera-dependent weight', () => {
    const material = new THREE.MeshStandardMaterial();
    new CloudShadow().apply(material);
    const f = compileWith(material, 'standard').fragmentShader;
    const body = f.slice(
      f.indexOf('void atmShadowCloudLightInfo('),
      f.indexOf('#define getDirectionalLightInfo atmShadowCloudLightInfo')
    );
    expect(body).not.toContain('atmColumnDrawn');
    expect(body).not.toContain('fromCamera');
    // The threshold where the light crosses the layer (C3): without a map
    // or a disc (this material) atmCloudThresholdAt returns the sky's own,
    // so the shadow is the same from every viewpoint; only a configured
    // disc (the volume's, centred on the camera) depends on the camera.
    expect(body).toContain(
      'light.color *= mix(1.0, exp(-atmColumnOpticalDepth(noise, threshold, lifted.y, toLight.y)), atmShadowCloudStrength);'
    );
    expect(f).not.toContain('#define ATM_CLOUD_DISC');
  });

  // Patched materials read the SAME uniform objects: one switch reaches all.
  it('switches every patched material with one uniform', () => {
    const shadow = new CloudShadow();
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshLambertMaterial();
    shadow.apply(a);
    shadow.apply(b);
    const ua = compileWith(a, 'standard').uniforms;
    const ub = compileWith(b, 'lambert').uniforms;
    expect(ua.atmShadowCloudOn).toBe(ub.atmShadowCloudOn);
    shadow.setEnabled(false);
    expect(ua.atmShadowCloudOn!.value).toBe(0);
    expect(shadow.enabled).toBe(false);
  });
});

/**
 * Why these matter: a caller that hands its shadows over to another set (the
 * city's to the globe's) fades them by the strength; a strength that only
 * switched would jump, and one the shader ignored would show both at once.
 */
describe('CloudShadow.setStrength', () => {
  it('is whole by default and mixes the column in by the share', () => {
    const shadow = new CloudShadow();
    expect(shadow.strength).toBe(1);
    const material = new THREE.MeshLambertMaterial();
    shadow.apply(material);
    const shader = compileWith(material, 'lambert');
    expect(shader.fragmentShader).toContain(
      'light.color *= mix(1.0, exp(-atmColumnOpticalDepth('
    );
    shadow.setStrength(0.4);
    expect(shadow.strength).toBe(0.4);
    expect(shader.uniforms['atmShadowCloudStrength']!.value).toBe(0.4);
  });

  it('reads no noise at strength 0', () => {
    const material = new THREE.MeshLambertMaterial();
    new CloudShadow().apply(material);
    expect(compileWith(material, 'lambert').fragmentShader).toContain(
      'atmShadowCloudOn > 0.5 && atmShadowCloudStrength > 0.0'
    );
  });

  it('refuses a strength outside 0 to 1, changing nothing', () => {
    const shadow = new CloudShadow();
    for (const bad of [-0.01, 1.01, Number.NaN, Infinity]) {
      expect(() => shadow.setStrength(bad)).toThrow(RangeError);
    }
    expect(shadow.strength).toBe(1);
  });
});

/**
 * Why these matter: a caller's own lit shader (the far woods' stand-ins) is
 * no three family, so it was skipped in silence and stood bright in a shadow
 * that covers the ground around it.
 */
describe('CloudShadow on a shader that asks for it', () => {
  const litShader = (asks: boolean) => {
    const material = new THREE.ShaderMaterial({
      lights: true,
      uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      vertexShader: 'void main() { gl_Position = vec4(0.0); }',
      fragmentShader:
        '#include <common>\n#include <lights_pars_begin>\nvoid main() { }',
    });
    if (asks) material.userData['cloudShadow'] = true;
    return material;
  };
  const compiled = (material: THREE.ShaderMaterial) => {
    const shader = {
      vertexShader: material.vertexShader,
      fragmentShader: material.fragmentShader,
      uniforms: material.uniforms,
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return shader;
  };

  it('patches it, and tells both its stages so', () => {
    const material = litShader(true);
    const shadow = new CloudShadow();
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    expect(shadow.applyToObject(mesh)).toBe(1);
    expect(shadow.applyToObject(mesh)).toBe(0);
    const shader = compiled(material);
    expect(shader.vertexShader.startsWith('#define ATM_CLOUD_SHADOW\n')).toBe(
      true
    );
    expect(shader.fragmentShader.startsWith('#define ATM_CLOUD_SHADOW\n')).toBe(
      true
    );
    expect(shader.fragmentShader).toContain(
      '#define getDirectionalLightInfo atmShadowCloudLightInfo'
    );
  });

  it('leaves one that does not ask alone', () => {
    const material = litShader(false);
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    expect(new CloudShadow().applyToObject(mesh)).toBe(0);
    expect(() => new CloudShadow().apply(material)).toThrow(TypeError);
  });
});

describe('CloudShadow with a coverage map, a disc and a lift', () => {
  const chunk = {
    glsl: 'uniform float uFlat;\nfloat atmCloudCoverageAt(vec2 xz) { return uFlat; }',
    uniforms: { uFlat: { value: 0.5 } },
  };

  // WHY: the volume's shadow must fall from exactly the clouds the volume
  // draws: the same map, the same disc, at the same (lifted) height. The
  // map and the disc change the shader text, so they are fixed before the
  // first patched material, and the program key says so.
  it('reads the threshold where the light crosses the layer, from the shared chunk', () => {
    const shadow = new CloudShadow();
    shadow.configureMap({ coverage: chunk, disc: true });
    const m = new THREE.MeshStandardMaterial();
    shadow.apply(m);
    const shader = compileWith(m, 'standard');
    const fs = shader.fragmentShader;
    expect(fs).toContain('#define ATM_CLOUD_COVERAGE');
    expect(fs).toContain('#define ATM_CLOUD_DISC');
    expect(fs).toContain(chunk.glsl);
    expect(fs).toContain('atmCloudThresholdAt(');
    expect(fs).toContain('world.y - atmShadowLiftM');
    expect(shader.uniforms['uFlat']!.value).toBe(0.5);
    expect(shader.uniforms['atmCoverThresholds']!.value).toHaveLength(33);
    expect(m.customProgramCacheKey()).toContain('|cloud-shadow-map-disc');
  });

  it('keeps the plain path, and its program key, without a map', () => {
    const shadow = new CloudShadow();
    const m = new THREE.MeshStandardMaterial();
    shadow.apply(m);
    const fs = compileWith(m, 'standard').fragmentShader;
    expect(fs).not.toContain('#define ATM_CLOUD_COVERAGE');
    expect(fs).not.toContain('#define ATM_CLOUD_DISC');
    expect(m.customProgramCacheKey().endsWith('|cloud-shadow')).toBe(true);
  });

  it('takes the lift, the disc radius and the cover live, as uniforms', () => {
    const shadow = new CloudShadow();
    shadow.configureMap({ coverage: chunk, disc: true });
    const m = new THREE.MeshStandardMaterial();
    shadow.apply(m);
    const u = compileWith(m, 'standard').uniforms;
    shadow.setLiftM(7_000);
    shadow.setDiscRadiusM(20_000);
    shadow.setCover(0.5);
    expect(u['atmShadowLiftM']!.value).toBe(7_000);
    expect(u['atmCoverDiscM']!.value).toBe(20_000);
    expect(u['atmShadowCover']!.value).toBe(0.5);
    expect(() => shadow.setDiscRadiusM(0)).toThrow(RangeError);
    // The disc's centre: a world point, or the camera.
    const centre = u['atmCoverDiscCentre']!.value as THREE.Vector3;
    shadow.setDiscCentre({ x: 5_000, z: 7_000 });
    expect(centre.toArray()).toEqual([5_000, 7_000, 0]);
    shadow.setDiscCentre(null);
    expect(centre.z).toBe(1);
    expect(() => shadow.setDiscCentre({ x: 0, z: Number.NaN })).toThrow(
      RangeError
    );
    expect(() => shadow.setLiftM(Number.NaN)).toThrow(RangeError);
    expect(() => shadow.setCover(-1)).toThrow(RangeError);
  });

  it('refuses a map change after the first patched material, and a bad chunk', () => {
    const shadow = new CloudShadow();
    expect(() =>
      shadow.configureMap({
        coverage: { glsl: 'float x() { return 0.0; }', uniforms: {} },
      })
    ).toThrow(RangeError);
    shadow.apply(new THREE.MeshStandardMaterial());
    expect(() => shadow.configureMap({ coverage: chunk })).toThrow(Error);
  });
});

describe('CloudShadow with the hex-tiled clouds', () => {
  // WHY: the shadow is the shadow of the clouds the sky draws, so it reads
  // the same hex-tiled field: the switch is copied at sync (as the cover's
  // threshold is), and the map's table comes in both versions.
  it('follows the sky’s switch at sync and carries both tables', () => {
    const shadow = new CloudShadow();
    const source = {
      cloudUniforms: {
        atmCloudTexture: { value: new THREE.Texture() },
        atmCloudOffset: { value: new THREE.Vector2() },
        atmCloudThreshold: { value: 0.4 },
        atmCloudHex: { value: 1 },
      },
    };
    shadow.sync(source);
    expect(shadow.uniforms.atmShadowCloudHex.value).toBe(1);
    source.cloudUniforms.atmCloudHex.value = 0;
    shadow.sync(source);
    expect(shadow.uniforms.atmShadowCloudHex.value).toBe(0);
    shadow.configureMap({
      coverage: {
        glsl: 'uniform float uFlat; float atmCloudCoverageAt(vec2 xz) { return uFlat; }',
        uniforms: { uFlat: { value: 0.5 } },
      },
    });
    const m = new THREE.MeshStandardMaterial();
    shadow.apply(m);
    const fs = compileWith(m, 'standard').fragmentShader;
    expect(fs).toContain('uniform float atmShadowCloudHex;');
    expect(fs).toContain(
      'atmCloudThresholdAt(crossing, atmShadowCloudThreshold, atmShadowCover, atmShadowCloudLive > 0.5 ? 2.0 : atmShadowCloudHex)'
    );
    expect(fs).toContain('atmCloudHexGrad(atmShadowCloudTexture');
    expect(shadow.uniforms['atmCoverThresholdsHex']!.value).toHaveLength(33);
  });
});

describe('CloudShadow with repeated clouds', () => {
  // WHY: a shadow of another size than the cloud above it belongs to no
  // cloud, so the repeat is copied at sync as the hex switch is. A source
  // that knows no repeat draws the tile once.
  it('follows the sky’s repeat at sync', () => {
    const shadow = new CloudShadow();
    expect(shadow.uniforms.atmShadowCloudRepeat.value).toBe(1);
    const clouds = {
      atmCloudTexture: { value: new THREE.Texture() },
      atmCloudOffset: { value: new THREE.Vector2() },
      atmCloudThreshold: { value: 0.4 },
    };
    shadow.sync({ cloudUniforms: { ...clouds, atmCloudRepeat: { value: 4 } } });
    expect(shadow.uniforms.atmShadowCloudRepeat.value).toBe(4);
    const m = new THREE.MeshStandardMaterial();
    shadow.apply(m);
    const fs = compileWith(m, 'standard').fragmentShader;
    expect(fs).toContain('uniform float atmShadowCloudRepeat;');
    expect(fs).toContain('uv *= atmShadowCloudRepeat;');
    shadow.sync({ cloudUniforms: clouds });
    expect(shadow.uniforms.atmShadowCloudRepeat.value).toBe(1);
  });
});

describe('CloudShadow with the live noise', () => {
  // WHY: the shadow is the shadow of the clouds the sky draws, so with the
  // live noise on it reads the same live field: the switch and the lattice
  // are copied at sync (as the hex switch), and the per-octave basis is the
  // SAME object, so the shadows follow the anchor and its drift with no
  // per-frame call (as the offset does). A source without them is the tile.
  it('follows the sky’s live switch, lattice and basis at sync', () => {
    const shadow = new CloudShadow();
    const lattice = new THREE.Texture();
    const basis = Array.from({ length: 7 }, () => new THREE.Vector4());
    const source = {
      cloudUniforms: {
        atmCloudTexture: { value: new THREE.Texture() },
        atmCloudOffset: { value: new THREE.Vector2() },
        atmCloudThreshold: { value: 0.4 },
        atmCloudHex: { value: 0 },
        atmCloudLive: { value: 1 },
        atmCloudLattice: { value: lattice as THREE.Texture | null },
        atmCloudLiveBasis: { value: basis },
        atmCloudLiveAmp: { value: [1, 2, 3, 4, 5, 6, 7] },
      },
    };
    shadow.sync(source);
    // The amplitudes are the sky's object too (the fine gain).
    expect(shadow.uniforms.atmShadowCloudLiveAmp.value).toBe(
      source.cloudUniforms.atmCloudLiveAmp.value
    );
    expect(shadow.uniforms.atmShadowCloudLive.value).toBe(1);
    expect(shadow.uniforms.atmShadowCloudLattice.value).toBe(lattice);
    expect(shadow.uniforms.atmShadowCloudLiveBasis.value).toBe(basis);
    shadow.sync({
      cloudUniforms: {
        atmCloudTexture: { value: new THREE.Texture() },
        atmCloudOffset: { value: new THREE.Vector2() },
        atmCloudThreshold: { value: 0.4 },
      },
    });
    expect(shadow.uniforms.atmShadowCloudLive.value).toBe(0);
    const m = new THREE.MeshStandardMaterial();
    shadow.apply(m);
    const fs = compileWith(m, 'standard').fragmentShader;
    expect(fs).toContain('uniform float atmShadowCloudLive;');
    expect(fs).toContain(
      'uniform vec4 atmShadowCloudLiveBasis[ATM_LIVE_OCTAVES];'
    );
    expect(fs).toContain(
      'if (atmShadowCloudLive > 0.5) return atmCloudLiveGrad(atmShadowCloudLattice, atmShadowCloudLiveBasis, atmShadowCloudLiveAmp, uv, atmShadowCloudOffset);'
    );
  });

  it('carries the live table with a map', () => {
    const shadow = new CloudShadow();
    shadow.configureMap({
      coverage: {
        glsl: 'uniform float uFlat; float atmCloudCoverageAt(vec2 xz) { return uFlat; }',
        uniforms: { uFlat: { value: 0.5 } },
      },
    });
    expect(shadow.uniforms['atmCoverThresholdsLive']!.value).toEqual([
      ...cloudCoverThresholds('live'),
    ]);
  });
});
