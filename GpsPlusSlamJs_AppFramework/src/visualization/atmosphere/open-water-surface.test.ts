/**
 * Why this file matters: a patch that misses its place in three's shader draws
 * a grey plate and says nothing, and a clock that jumps is seen by everybody.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { AtmosphereHaze } from './atmosphere-haze.js';
import { CloudShadow } from './cloud-shadow.js';
import {
  OPEN_WATER_ATTRIBUTES,
  OpenWaterSurface,
} from './open-water-surface.js';

const NEAR = { fromM: 900, toM: 1400 };
const DAY_S = 86_400;

/** three's real source for the material, patched. */
function compile(
  { material }: OpenWaterSurface,
  { vertexShader, fragmentShader } = THREE.ShaderLib.standard
) {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader,
    fragmentShader,
  };
  material.onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    {} as THREE.WebGLRenderer
  );
  return shader;
}

describe('OpenWaterSurface', () => {
  // WHY: an attribute or uniform that the shader misses reads as 0 without a
  // word, and the water then has no waves, no bank or no clock.
  it('reads what the geometry says, and shares its uniforms', () => {
    const water = new OpenWaterSurface({ near: NEAR });
    const { vertexShader, uniforms } = compile(water);
    for (const name of Object.values(OPEN_WATER_ATTRIBUTES)) {
      expect(vertexShader).toMatch(
        new RegExp(`attribute (float|vec2) ${name};`)
      );
    }
    for (const [name, uniform] of Object.entries(water.uniforms)) {
      expect(uniforms[name]).toBe(uniform);
    }
  });

  // WHY: three's light sums would cost a phone as much again, for a result
  // that is thrown away.
  it("takes the place of three's own light", () => {
    const { fragmentShader } = compile(new OpenWaterSurface({ near: NEAR }));
    expect(fragmentShader).not.toContain('#include <lights_fragment_begin>');
    expect(fragmentShader).not.toContain('#include <lights_physical_fragment>');
    const at = (text: string) => fragmentShader.indexOf(text);
    expect(at('outgoingLight = waterColour;')).toBeGreaterThan(
      at('vec3 outgoingLight =')
    );
    expect(at('#include <opaque_fragment>')).toBeGreaterThan(
      at('outgoingLight = waterColour;')
    );
  });

  // WHY: the wakes behind pillars are the only sign that a river streams. With the
  // thin foam of open water they are lost in the shade of the bridge.
  it('covers the water with the foam of a wake', () => {
    const { fragmentShader } = compile(new OpenWaterSurface({ near: NEAR }));
    const most = /lace \* ([\d.]+) \* wake \* wake \* wake/.exec(
      fragmentShader
    );
    expect(Number(most?.[1])).toBeGreaterThan(0.9);
    expect(Number(most?.[1])).toBeLessThanOrEqual(1);
  });

  // WHY: a page with painted water below needs the surface only where it is
  // seen from close by; working out pixels that are not drawn costs a phone its
  // frame rate, and a surface that writes depth hides what is blended later.
  it('ends far pixels before the waves and writes no depth', () => {
    const water = new OpenWaterSurface({ near: NEAR });
    const { fragmentShader } = compile(water);
    expect(water.material.transparent).toBe(true);
    expect(water.material.depthWrite).toBe(false);
    expect(water.uniforms.uWaterNear.value.toArray()).toEqual([900, 1400]);
    const discard = fragmentShader.indexOf('if (waterFade <= 0.0) discard;');
    expect(discard).toBeGreaterThan(0);
    expect(fragmentShader.indexOf('vec3 waterColour;')).toBeGreaterThan(
      discard
    );
  });

  // WHY: with both ends equal the fade divides by zero, and the graphics card
  // draws holes or nothing instead of saying so.
  it('refuses a range that is none', () => {
    for (const near of [
      { fromM: 5, toM: 5 },
      { fromM: -1, toM: 5 },
      { fromM: 0, toM: Infinity },
    ]) {
      expect(() => new OpenWaterSurface({ near })).toThrow(RangeError);
    }
  });

  // WHY: a city's water ends with its mesh in a straight cut. It has to take the
  // colour of the map it ends on BEFORE it fades, or the map's names shine
  // through dark water.
  it('ends softly at a rim: the map colour first, then the fade', () => {
    const paint = new THREE.Color(0.2, 0.3, 0.4);
    const map = { paint, fromM: 480, toM: 2400 };
    const rim = { leanM: 500, fadeM: 200, map };
    const water = new OpenWaterSurface({ near: NEAR, rim });
    expect(water.material.defines).toHaveProperty('WATER_RIM');
    const u = water.uniforms;
    expect(u.uWaterRim.value.toArray()).toEqual([500, 200]);
    water.setRimBox({ minX: -900, minZ: -2400, maxX: 2400, maxZ: 1300 });
    expect(u.uWaterRimBox.value.toArray()).toEqual([-900, -2400, 2400, 1300]);
    expect(u.uWaterRimPaint.value.equals(paint)).toBe(true);
    expect(u.uWaterRimMap.value.toArray()).toEqual([480, 2400]);
    const { fragmentShader, vertexShader } = compile(water);
    expect(vertexShader).toContain('vWaterRimAt = transformed.xz;');
    expect(fragmentShader).toContain(
      'waterFade *= smoothstep(0.0, uWaterRim.y, waterInsideM);'
    );
    // The lean is whole where the fade begins.
    expect(fragmentShader).toContain(
      '(1.0 - smoothstep(uWaterRim.y, uWaterRim.x, waterInsideM))'
    );
  });

  // WHY: a rim that is soft from 2,500 m up greys the river under a camera near
  // the ground, so the caller widens it with the height; a wrong one is a bug.
  it('takes another reach of its rim while it is drawn', () => {
    const rim = {
      leanM: 500,
      fadeM: 200,
      map: { paint: new THREE.Color(), fromM: 1, toM: 2 },
    };
    const water = new OpenWaterSurface({ near: NEAR, rim });
    water.setRimReach({ leanM: 200, fadeM: 60 });
    expect(water.uniforms.uWaterRim.value.toArray()).toEqual([200, 60]);
    expect(() => water.setRimReach({ leanM: 60, fadeM: 60 })).toThrow(
      RangeError
    );
    expect(water.uniforms.uWaterRim.value.toArray()).toEqual([200, 60]);
  });

  // WHY: another app draws the same surface without a rim, and its picture must
  // not change by a pixel: all of the rim stands behind its define.
  it('has nothing of the rim in a program without one', () => {
    const water = new OpenWaterSurface({ near: NEAR });
    expect(water.material.defines).not.toHaveProperty('WATER_RIM');
    const { fragmentShader, vertexShader } = compile(water);
    for (const text of [fragmentShader, vertexShader]) {
      const without = text.replace(/#ifdef WATER_RIM[^]*?#endif/g, '');
      expect(without).not.toMatch(/rim/i);
    }
  });

  // WHY: ranges out of order divide by zero or fade before the lean.
  it('refuses a rim whose ranges are none', () => {
    const paint = new THREE.Color();
    const map = { paint, fromM: 480, toM: 2400 };
    for (const rim of [
      { leanM: 200, fadeM: 200, map },
      { leanM: 500, fadeM: 0, map },
      { leanM: Number.NaN, fadeM: 200, map },
      { leanM: 500, fadeM: 200, map: { ...map, toM: 480 } },
    ]) {
      expect(() => new OpenWaterSurface({ near: NEAR, rim })).toThrow(
        RangeError
      );
    }
  });

  // WHY: at the hand-over to the painted ground both have to stand in the same
  // haze and under the same clouds, or an edge shows.
  it('takes cloud shadows and haze like the ground beside it', () => {
    const water = new OpenWaterSurface({ near: NEAR });
    new CloudShadow().apply(water.material);
    new AtmosphereHaze({ visibilityKm: 45 }).apply(water.material);
    const { fragmentShader } = compile(water);
    expect(fragmentShader).toContain('atmHazeKeep');
    // The shadow renames the function: the water has to call it by that name.
    expect(
      fragmentShader.indexOf('getDirectionalLightInfo(directionalLights[0]')
    ).toBeGreaterThan(
      fragmentShader.indexOf('#define getDirectionalLightInfo')
    );
  });

  // WHY: the environment is baked without the veil at the horizon, and under a
  // globe another sky is drawn. Waves that mirror it lose their pale crests.
  it('mirrors the sky that is drawn, where the haze knows it', () => {
    const water = new OpenWaterSurface({ near: NEAR });
    const alone = compile(water).fragmentShader;
    expect(alone).not.toContain('#define ATM_HAZE_DRAWN_SKY');
    new AtmosphereHaze({ visibilityKm: 45 }).apply(water.material);
    const { fragmentShader } = compile(water);
    const declared = fragmentShader.indexOf('#define ATM_HAZE_DRAWN_SKY');
    expect(declared).toBeGreaterThan(0);
    expect(fragmentShader.indexOf('sky = atmHazeDrawnSky(R);')).toBeGreaterThan(
      declared
    );
  });

  // WHY: seen flat the last kilometre is a few pixels high. A lean that is even in
  // metres is an edge there, bright water against the dark paint at sunset.
  it('leans to the paint evenly on the screen where it is seen flat', () => {
    const { fragmentShader } = compile(new OpenWaterSurface({ near: NEAR }));
    const source = /float leanOnScreen = (.+);/.exec(fragmentShader)![1]!;
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the shader's own line, run as it is
    const lean = new Function(
      'waterAway',
      'leanFrom',
      'to',
      `const uWaterNear = { y: to }; return ${source};`
    ) as (away: number, from: number, to: number) => number;
    expect(lean(320, 320, 1300)).toBe(0);
    expect(lean(1300, 320, 1300)).toBeCloseTo(1, 12);
    // Half of the way on the screen, which goes by the reciprocal of the metres.
    expect(lean(2 / (1 / 320 + 1 / 1300), 320, 1300)).toBeCloseTo(0.5, 12);
    // A range from 0 on is allowed.
    expect(lean(500, 0, 1300)).toBe(1);
  });

  // WHY: a chunk that a three update renames has to stop the compile by name.
  it.each([
    ['vertexShader', 'common'],
    ['vertexShader', 'project_vertex'],
    ['fragmentShader', 'common'],
    ['fragmentShader', 'clipping_planes_fragment'],
    ['fragmentShader', 'lights_physical_fragment'],
    ['fragmentShader', 'lights_fragment_begin'],
    ['fragmentShader', 'lights_fragment_maps'],
    ['fragmentShader', 'lights_fragment_end'],
    ['fragmentShader', 'opaque_fragment'],
  ] as const)('names the chunk it misses: %s, %s', (stage, chunk) => {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const source = {
      ...THREE.ShaderLib.standard,
      vertexShader,
      fragmentShader,
    };
    source[stage] = source[stage].replaceAll(`#include <${chunk}>`, '');
    expect(() => compile(new OpenWaterSurface({ near: NEAR }), source)).toThrow(
      `has no "#include <${chunk}>" to patch after`
    );
  });

  // WHY: a phone reads these in 32 bits. A clock that grows for a day moves in
  // steps, and one that starts again anywhere but at its period jumps.
  it('keeps its clocks small, and moves on evenly after a day', () => {
    const water = new OpenWaterSurface({ near: NEAR });
    const read = (seconds: number): number[] => {
      water.setTime(seconds);
      const u = water.uniforms;
      return [
        u.uWaterTurns.value,
        ...u.uWaterGust.value.toArray(),
        ...u.uWaterRipple.value.toArray(),
        ...u.uWaterFar.value.toArray(),
      ].map(Math.fround);
    };
    const [turns, ...drifts] = read(DAY_S);
    expect(turns).toBeLessThan(1024);
    for (const drift of drifts) expect(drift).toBeLessThan(1);
    const stepAt = (from: number) => {
      const [a, b] = [read(from), read(from + 1 / 30)];
      return a.map((value, i) => {
        const step = b[i]! - value;
        // Over the end of a period: the pictures repeat there.
        return step < -0.5 ? step + (i === 0 ? 1024 : 1) : step;
      });
    };
    stepAt(DAY_S).forEach((step, i) => {
      expect(step).toBeCloseTo(stepAt(3)[i]!, 4);
    });
    expect(() => water.setTime(Number.NaN)).toThrow(RangeError);
  });

  // WHY: the line at the bank reads the wind's clock and the lives'. Taken any
  // number of times that is not whole, it jumps where they start again.
  it('moves the line at the bank by whole turns of the shared clocks', () => {
    const { fragmentShader } = compile(new OpenWaterSurface({ near: NEAR }));
    expect(fragmentShader).toContain('- 3.0 * uWaterGust');
    // Half a turn a life, and the lives are an even number.
    expect(fragmentShader).toContain('sin(PI * vWaterLives.x)');
  });

  // WHY: once in 85 minutes the count of lives starts again. Patches with
  // another luck then would all change at once.
  it('draws the same luck for the last life and the one before the first', () => {
    const { fragmentShader } = compile(new OpenWaterSurface({ near: NEAR }));
    const luck = /fract\(born \* vec2\(([\d.e-]+), ([\d.e-]+)\)\)/.exec(
      fragmentShader
    )!;
    for (const share of [Number(luck[1]), Number(luck[2])]) {
      const turns = share * 1024;
      expect(turns).toBeCloseTo(Math.round(turns), 5);
      // An odd number: all 1024 lives differ.
      expect(Math.round(turns) % 2).toBe(1);
    }
  });
});
