/**
 * Guardrails for the ambient occlusion in `BuildingView`, read from source.
 *
 * WHY SOURCE TEXT: `BuildingView` constructs a `THREE.WebGLRenderer`, so the
 * unit suite cannot instantiate it, and the properties below are about
 * where code sits, not what one frame looks like (the frame itself is pinned
 * in `playwright-tests/scene-3d.spec.js`). Same precedent as
 * `building-view-content.test.ts`.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { HAZE_START_RATIO } from "./atmosphere-rig.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(here, "building-view.ts"), "utf8");
const AO_MODULE = "visualization/ambient-occlusion";

const numberAfter = (pattern: RegExp): number => {
  const match = pattern.exec(source);
  if (match === null)
    throw new Error(`not found in building-view.ts: ${pattern}`);
  return Number(match[1]);
};

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|js)$/.test(name) && !/\.test\.|\.spec\./.test(name)
      ? [full]
      : [];
  });

describe("BuildingView's ambient occlusion", () => {
  // Why this test matters: the demo draws its AO with display exponent 1 (the
  // linear factor straight onto the encoded canvas, the stronger look), while
  // the framework keeps its own 1 / 2.2 for every other caller. It is the
  // demo's fixed choice, so no link or option may reach it: a knob here would
  // bring back two looks that every AO bound would have to hold for.
  it("draws the AO with display exponent 1, and no link changes it", () => {
    expect(source).toMatch(/\nconst AO_DISPLAY_EXPONENT = 1;\n/);
    expect(source).toMatch(
      /createAmbientOcclusion\(\{[^}]*displayExponent: AO_DISPLAY_EXPONENT,/,
    );
    const main = readFileSync(path.join(here, "main.ts"), "utf8");
    expect(main).not.toMatch(/aoDisplayExponent/);
  });

  // Why this test matters: the AO factor is exactly 1 past its fade end, which
  // is what keeps the fogged distance and the sky bit-identical with AO on. A
  // fade end moved past where the fog starts at the SHORTEST render distance
  // would darken fog and break the light gates' sky and horizon colours.
  // At the SHIPPED haze start: the light dialog may lower it for a tuning
  // look, and the gates run at the defaults.
  it("fades out before the nearest the fog ever starts", () => {
    const farPlane = numberAfter(/export const FAR_PLANE_M = ([\d.]+);/);
    const fogRatio = HAZE_START_RATIO;
    const fadeStart = numberAfter(/const AO_FADE = \{ fadeStartM: ([\d.]+),/);
    const fadeEnd = numberAfter(/const AO_FADE = \{[^}]*fadeEndM: ([\d.]+) \}/);
    expect(fadeStart).toBeLessThan(fadeEnd);
    expect(fadeEnd).toBeLessThan(farPlane * fogRatio);
  });

  // Why this test matters: every `renderer.render` resets `renderer.info`, so
  // an AO pass drawn before the cost capture would report the AO's own
  // full-screen draws as the scene's cost to the perf overlay and the e2e.
  it("is drawn after the frame's draw cost is captured", () => {
    const capture = source.indexOf("this.lastDrawCost = {");
    const frameAo = source.indexOf("this.ao.render();", capture);
    expect(capture).toBeGreaterThan(-1);
    expect(frameAo).toBeGreaterThan(capture);
    // Right behind the capture, not some later render elsewhere in the file.
    expect(frameAo - capture).toBeLessThan(400);
  });

  // Why this test matters: the AO's own programs took about half a second of
  // the first frame. They are compiled in the hold before it only if the
  // hold's draw runs the AO as the frame does.
  it("is part of the draw that is compiled before the first frame", () => {
    const hold = /createFirstDrawCompile\(\{[\s\S]*?\n {4}\}\);/.exec(source);
    expect(hold?.[0]).toMatch(
      /this\.renderer\.render\(this\.scene, this\.camera\);[\s\S]*this\.ao\.render\(\);/,
    );
  });

  // Why this test matters: AR is kept free of the AO by construction (its own
  // renderer; `BuildingView` suspended). This pins the construction: nothing in
  // OsmDemo but `BuildingView`, and nothing in the framework's AR code, reaches
  // the module.
  it("is imported by BuildingView only, and by no framework AR code", () => {
    const demoImporters = sourceFiles(here)
      .filter((file) => readFileSync(file, "utf8").includes(AO_MODULE))
      .map((file) => path.relative(here, file).replace(/\\/g, "/"));
    expect(demoImporters).toEqual(["building-view.ts"]);

    const frameworkAr = path.join(
      here,
      "../../GpsPlusSlamJs_AppFramework/src/ar",
    );
    const arImporters = sourceFiles(frameworkAr).filter((file) =>
      /ambient-occlusion/.test(readFileSync(file, "utf8")),
    );
    expect(arImporters).toEqual([]);
  });
});
