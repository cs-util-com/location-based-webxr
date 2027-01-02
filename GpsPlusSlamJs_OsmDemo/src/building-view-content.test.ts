/**
 * Guardrail: map-derived content is routed through `this.content`, not to the
 * scene directly.
 *
 * WHY A SOURCE-TEXT TEST, which is unusual and is the point. `scene-content.ts`
 * names one failure mode twice — *"an edit that attaches AR-relevant content
 * straight to `BuildingView`'s scene leaves it behind, and the symptom is
 * content missing in AR while every desktop test stays green"* — and the first
 * version of this milestone guarded it nowhere. It cannot be guarded at
 * runtime: `BuildingView` constructs a `THREE.WebGLRenderer`, so the unit suite
 * cannot instantiate it, and the desktop e2e passes either way BY DEFINITION —
 * on desktop both parents render identically. The defect is invisible until AR
 * runs, which is the definition of a thing that needs a static check.
 *
 * Precedent in this workspace for reading source as text rather than importing
 * it: `agent-loop-config.test.ts`, `retracted-osm-figures-in-docs.test.ts`,
 * `internal-subpath-guardrail.test.ts` and `ip-guardrail.test.ts`.
 *
 * What it does NOT do: decide whether a given object *should* be AR content.
 * That is a judgement recorded in `scene-content.ts`. This only makes the
 * split explicit, so adding a fifth object to the scene is a deliberate act
 * with a red gate attached rather than an oversight.
 *
 * @see scene-content.ts.md
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(path.join(HERE, "building-view.ts"), "utf-8");

/**
 * Everything `BuildingView` may attach directly to its own scene, with the
 * reason each one is NOT AR content.
 *
 * Keyed on the field name as written at the call site. Kept as a table rather
 * than a count so a failure names the object, and so the reason travels with
 * the exemption instead of living in a commit message.
 */
const SCENE_ONLY: readonly {
  readonly expression: string;
  readonly why: string;
}[] = [
  {
    expression: "new THREE.AmbientLight(0xffffff, 0.25)",
    why: "AR uses the framework scene's own lighting (ambient 0.5 / directional 0.8)",
  },
  { expression: "this.sun", why: "same — AR does not carry the sun rig" },
  {
    expression: "this.ground",
    why: "AR hides the ground plane by design (ground mode `none`)",
  },
  {
    expression: "this.undergroundLines",
    why: "not part of AR content, and its material disables depth testing - with no ground plane in AR it would paint across the passthrough",
  },
  {
    expression: "this.routeLine",
    why: "the NPC is not part of AR content",
  },
  { expression: "this.agent", why: "same as routeLine" },
];

/**
 * `this.scene.add(x)` / `this.scene.remove(x)`, capturing `x`.
 *
 * Allows ONE level of nested parentheses, because the argument is sometimes a
 * constructor call (`new THREE.AmbientLight(0xffffff, 0.25)`). A plain
 * `[^)]+?` truncates that at the inner paren and the exemption then never
 * matches — which is how the first run of this guard failed, and is worth
 * keeping as a comment because the truncation is silent in the other
 * direction: a table entry written to match the TRUNCATED text would pass
 * while describing something that is not what the code says.
 */
const SCENE_ATTACH =
  /this\.scene\.(?:add|remove)\(\s*((?:[^()]|\([^()]*\))*?)\s*\)/g;

describe("BuildingView routes AR content through the content root", () => {
  it("attaches nothing to the scene directly except the recorded exemptions", () => {
    // THE ASSERTION THAT WOULD HAVE CAUGHT THE ORIGINAL DEFECT. Before this
    // milestone the cell mesh, its outlines and the layer group all went
    // straight to the scene; in AR that is a city that does not appear.
    const attached = [...SOURCE.matchAll(SCENE_ATTACH)].map((m) =>
      (m[1] ?? "").replace(/\s+/g, " ").trim(),
    );
    const allowed = new Set(SCENE_ONLY.map((entry) => entry.expression));

    const unexpected = attached.filter(
      (expression) => !allowed.has(expression),
    );

    expect(
      unexpected,
      "attached straight to the scene — is this AR content? If yes it belongs " +
        "on `this.content`; if no, add it to SCENE_ONLY with the reason.",
    ).toEqual([]);
  });

  it("actually finds the attachments, so the check cannot pass vacuously", () => {
    // A renamed field, a reformatted call or a regex that stopped matching
    // would each make the assertion above succeed over an empty list — the
    // failure mode every guard in this workspace has hit at least once.
    const attached = [...SOURCE.matchAll(SCENE_ATTACH)];
    expect(attached.length).toBeGreaterThanOrEqual(SCENE_ONLY.length);
  });

  it("keeps the AR content on the content root", () => {
    // The positive half. Without it, "move everything back to the scene and
    // add it all to SCENE_ONLY" would pass the first test.
    for (const expression of [
      "this.group",
      "this.cellMesh",
      "this.cellOutlines",
      // N6/DEC-K4. THE ASSERTION WITH TEETH FOR THE BEACONS: the negative
      // half above matches only `this.scene.add(...)`, so a beacon routed
      // through `this.content` trips nothing there — and could later be moved
      // to the scene with no gate noticing. A quest marker left behind on
      // entering AR is the wrong half of the feature: the map already shows
      // the quest, and AR is where you walk to it.
      "this.questBeacons.root",
    ]) {
      expect(
        SOURCE.includes(`this.content.add(${expression})`),
        `${expression} must be attached to the content root, not the scene`,
      ).toBe(true);
    }
  });

  it("frees the beacons on teardown, after the frame is cancelled", () => {
    // The symmetric half of the attachment guard above. The beacons hang off
    // `this.content`, so the scene-level teardown never sees them, and
    // `quest-beacon.test.ts` exercises `dispose()` in isolation — which is
    // exactly why the missing CALL stayed green until the PR #342 review
    // caught it; without this guard it is exactly as droppable again (PR #343
    // review). The ordering half keeps the file's own "Cancelled FIRST" claim
    // and `building-view.ts.md`'s teardown invariant true — inert in effect
    // today, because `dispose()` is synchronous and no queued frame can
    // interleave, but a guard that pins the call may as well pin the order
    // the docs promise.
    expect(SOURCE).toMatch(
      /dispose\(\): void \{[\s\S]*?this\.cancelFrame\(\);[\s\S]*?this\.questBeacons\.dispose\(\)/,
    );
  });

  it("cancels the scheduled frame in the one helper every canceller calls", () => {
    // Teardown, suspend and the shadow switch's hold cancel through
    // `cancelFrame`; the guards around this one pin the calls, this one pins
    // that the helper really cancels and forgets the id.
    expect(SOURCE).toMatch(
      /private cancelFrame\(\): void \{\s*if \(this\.frame !== undefined\) cancelAnimationFrame\(this\.frame\);\s*this\.frame = undefined;\s*clearTimeout\(this\.restTimer\);\s*\}/,
    );
  });
});

describe("trees and lamps in the first frame after a rebuild", () => {
  // Why: a rebuild asks for one frame, and a view at rest draws no second.
  // Without this call that frame shows no trunk trees until the camera
  // moves. The sort itself is tested in the Osm package (`before-render`).
  it("sorts them before every render of the scene", () => {
    expect(SOURCE).toMatch(/\n {4}repackBeforeRender\(this\.scene\);\n/);
    // The scene has one such hook: a second user would switch the sort off.
    expect(SOURCE).not.toMatch(/scene\.onBeforeRender/);
  });
});

describe("the clouds' shadows (`?cloudshadow`)", () => {
  // WHY: the rig is tested with a fake sky; these lines sit in a class that
  // needs a WebGL context. Without them AR would dim a room by a city's
  // clouds, and the shadows would stand still once the camera rests.
  it("are off while AR owns the view, and back after it", () => {
    expect(SOURCE).toMatch(
      /suspend\(\): void \{[\s\S]*?this\.atmosphere\.setCloudShadows\(false\);[\s\S]*?\n {2}\}/,
    );
    expect(SOURCE).toMatch(
      /resume\(\): void \{[\s\S]*?this\.atmosphere\.setCloudShadows\(true\);[\s\S]*?\n {2}\}/,
    );
  });

  it("drift before the frame is prepared, and ask for the next frame only while cast", () => {
    expect(SOURCE).toMatch(
      /this\.atmosphere\.driftClouds\(atMs\);\s*this\.prepareWater\(atMs\);\s*this\.prepareFrame\(\);/,
    );
    expect(SOURCE).toMatch(
      /\} else if \(this\.atmosphere\.castsCloudShadows\) \{\s*this\.keepMoving\(CLOUD_FRAME_MS\);/,
    );
  });
});

describe("what moves by itself", () => {
  // WHY: `LifeView` is tested without a GPU; these lines sit in a class that
  // needs one. Without the question birds hang still in the air of a view at
  // rest, and a frame asked for without it is the endless loop this view must
  // not have. In AR no ground is drawn, and nothing invented may be shown.
  it("asks for frames only while it moves, and is not drawn in AR", () => {
    expect(SOURCE).toMatch(
      /\} else if \(this\.life\.wantsFrame\(\)\) \{\s*this\.keepMoving\(LIFE_FRAME_MS\);/,
    );
    expect(SOURCE).toMatch(
      /this\.life\.follow\(\s*this\.camera,\s*atMs,\s*this\.ground\.visible && this\.arShellMaterial === undefined,\s*\);/,
    );
  });
});

describe("the exact water near the camera", () => {
  // WHY: `open-water.ts` is tested without a GPU; these lines sit in a class
  // that needs one. Without the question the water stands still at rest, and a
  // frame asked for without it is the endless loop this view must not have.
  it("asks for the next frame of a resting view only while water moves in it", () => {
    expect(SOURCE).toMatch(
      /\} else if \(this\.waterMoves\(\) \|\| this\.trafficMoves\(\)\) \{\s*this\.keepMoving\(WATER_FRAME_MS\);/,
    );
    expect(SOURCE).toMatch(
      /private waterMoves\(\): boolean \{\s*if \(this\.world\?\.showsCity\(\) === false\) return false;\s*return this\.openWater\?\.wantsFrame\(this\.camera\) === true;/,
    );
  });

  // WHY: cars that drive are the other reason a resting view goes on drawing.
  // Asked without the layer's own answer it would draw for ever in a desert.
  it("asks for it for cars only while the traffic moves in the picture", () => {
    expect(SOURCE).toMatch(
      /private trafficMoves\(\): boolean \{\s*if \(this\.world\?\.showsCity\(\) === false\) return false;\s*return this\.near\.object\.visible && this\.near\.traffic\.moves;/,
    );
  });

  // WHY: far out the 2 cm between ground and water are less than the depth
  // buffer can tell. Without this line the paint flickers through the water.
  it("has the ground drawn a little behind it", () => {
    expect(SOURCE).toMatch(
      /new THREE\.MeshStandardMaterial\(\{\s*\.\.\.GROUND_OFFSET,/,
    );
  });

  // WHY: the surface lies on the painted ground; over the bare ground, the
  // height ramp or a camera picture in AR it would float in the air.
  it("lies on the painted ground or is not drawn", () => {
    expect(SOURCE).toMatch(
      /this\.landUse\.showing\(\) &&\s*this\.ground\.visible &&\s*this\.arShellMaterial === undefined;/,
    );
  });
});

describe("the details near the camera", () => {
  // WHY: `near-view.ts` is tested without a GPU; these lines sit in a class
  // that needs one. Without the first lane lines are darker than the road at
  // noon, without the second nothing is ever chosen to be drawn, and in AR it would hang in the picture of the real street.
  // Without the third a shadow stays where its model stood.
  it("follow the camera over the drawn ground, and are freed", () => {
    expect(SOURCE).toMatch(
      /this\.near\.setGain\(this\.cityLook\.neutralSurfaceFactor\);\s*const hasNewCasters = this\.near\.follow\(\s*this\.camera,\s*this\.ground\.visible && this\.arShellMaterial === undefined,\s*atMs,\s*this\.stillTraffic,\s*\);\s*if \(hasNewCasters\) this\.cityShadows\.castersChanged\(\);/,
    );
    expect(SOURCE).toMatch(
      /dispose\(\): void \{[\s\S]*?this\.near\.dispose\(\)/,
    );
  });
});

describe("the world around the city", () => {
  // WHY, for all of these: `world-trial.ts` is tested with fakes, and the
  // lines that call it sit in a class that needs a WebGL context.
  it("is freed before AR takes the GPU, and on teardown", () => {
    expect(SOURCE).toMatch(
      /suspend\(\): void \{\s*if \(this\.suspended\) return;\s*this\.suspended = true;\s*this\.world\?\.release\(\);/,
    );
    expect(SOURCE).toMatch(
      /dispose\(\): void \{[\s\S]*?this\.cancelFrame\(\);[\s\S]*?this\.world\?\.release\(\);/,
    );
  });

  it("draws in place of the city's frame and its ambient occlusion, or not at all", () => {
    expect(SOURCE).toMatch(
      /const worldDrew = this\.world\?\.draw\(atMs\) === true;\s*if \(!worldDrew\) this\.renderer\.render\(this\.scene, this\.camera\);/,
    );
    expect(SOURCE).toContain("if (!worldDrew) this.ao.render();");
  });

  it("cross-fades over the finished frame, the ambient occlusion's too", () => {
    // Why this test matters: drawn before the ambient occlusion, the kept
    // picture is painted over by it, and the picture kept for the next
    // switch lacks the occlusion the city shows.
    expect(SOURCE).toMatch(
      /if \(!worldDrew\) this\.ao\.render\(\);[\s\S]{0,200}?this\.world\?\.afterFrame\(atMs\);/,
    );
  });

  it("asks for a stencil buffer only for it", () => {
    expect(SOURCE).toContain(
      "...(options.stencil === true ? { stencil: true } : {}),",
    );
  });

  // Why this test matters: the globe's code is as large as the page's own. In
  // the page's first file it would hold everything back.
  it("has its globe in a file of its own, and its rules with the page", () => {
    const read = (file: string) => readFileSync(path.join(HERE, file), "utf-8");
    const main = read("main.ts");
    expect(main).toContain('await import("./world-globe.js")');
    // With the page, so that no slow file leaves the city alone.
    expect(main).toMatch(/^import [^;]*?from "\.\/world-trial\.js";/m);
    const globe = /^import (?!type )[^;]*?from "\.\/world-globe\.js";/m;
    for (const source of [SOURCE, main, read("world-trial.ts")]) {
      expect(source).not.toMatch(globe);
      expect(source).not.toMatch(/^import [^;]*?from "gps-plus-slam-globe/m);
    }
  });
});

describe("the demo store keeps its devtools summariser wired", () => {
  it("passes summariseSnapshot to the factory", () => {
    // The migration DROPPED this once already, and nothing noticed: devtools
    // then deep-walked the whole ~931-cell snapshot on every dispatch, which is
    // the 71 ms cost the serialisable exemption two lines away exists to avoid.
    // Source text for the same reason the framework side is: the only consumer
    // of a state sanitizer is the browser extension.
    const source = readFileSync(path.join(HERE, "osm-store.ts"), "utf-8");
    expect(source).toMatch(/devToolsStateSanitizer:\s*summariseSnapshot/);
  });
});

describe("suspend/resume — the desktop renderer's AR lifecycle (M5)", () => {
  it("gates EVERY frame request behind one flag, not each call site", () => {
    // `requestFrame` has a dozen callers in this file — a terrain load landing,
    // a snapshot publishing, a resize, a camera change — and a suspended view
    // can still be driven down any of them. Refusing inside `requestFrame` is
    // the only place that covers them all; guarding the call sites instead is a
    // list that the next one added will not be on.
    expect(SOURCE).toMatch(
      /private requestFrame\(\): void \{[\s\S]{0,600}?if \(this\.suspended\) return;/,
    );
  });

  it("cancels a frame already in flight rather than only refusing new ones", () => {
    // `requestFrame` coalesces, so one callback can already be scheduled when
    // AR starts. Left alone it renders the desktop scene once, on the frame
    // after the session began, for nothing.
    expect(SOURCE).toMatch(
      /suspend\(\): void \{[\s\S]{0,400}?this\.cancelFrame\(\)/,
    );
  });

  it("hides with `visibility`, never with `display`", () => {
    // A `display: none` canvas has a zero-sized box, and this class observes
    // its container with a `ResizeObserver` — so hiding that way would resize
    // the drawing buffer to 0×0, and returning from AR would find a renderer
    // sized for an element that had no size. Blank pane, no error.
    const suspend = /suspend\(\): void \{[\s\S]*?\n {2}\}/.exec(SOURCE)?.[0];
    expect(suspend).toContain('style.visibility = "hidden"');
    // On the ASSIGNMENT, not the word: the method's own comment explains why
    // `display` is wrong, and a naive substring check flags that explanation.
    expect(suspend).not.toContain("style.display");
  });

  it("schedules a frame on resume, because nothing else will", () => {
    // The scene is static and frames are on demand, so without this the pane
    // stays exactly as it was when the session started — which, having been
    // hidden, means blank.
    const resume = /resume\(\): void \{[\s\S]*?\n {2}\}/.exec(SOURCE)?.[0];
    expect(resume).toContain("this.requestFrame()");
  });

  // WHY: rebuilt pins and beacons are born not casting, so a refetch or a new
  // quest mid-session would silently drop their shadows. The casting is held
  // and re-applied after both rebuilds, like the shell material.
  it("re-applies the AR shadow casting after every caster rebuild", () => {
    const render = SOURCE.slice(
      SOURCE.indexOf("this.setArShellMaterial(this.arShellMaterial);"),
    );
    expect(render.slice(0, 400)).toContain("this.reapplyArShadowCasting();");
    const beacons = SOURCE.slice(SOURCE.indexOf("setQuestBeacons(placements"));
    expect(beacons.slice(0, 200)).toContain("this.reapplyArShadowCasting();");
  });

  // WHY: the forests are off in AR. The pause rides the
  // shell material, which render() re-applies after every rebuild, so a
  // refetch during AR cannot bring the invented trees back.
  it("pauses the forests together with the AR shell material", () => {
    const start = SOURCE.indexOf("  setArShellMaterial(material");
    const body = SOURCE.slice(start, SOURCE.indexOf("\n  }\n", start));
    expect(body).toContain("this.forests?.setAr(material !== undefined);");
  });

  // WHY: street lamps and bollards are not
  // drawn in AR either, held by the same mechanism under their own flag so a
  // rebuild during AR stays hidden, and a hidden mesh never repacks its cut.
  it("hides the street furniture together with the AR shell material", () => {
    const start = SOURCE.indexOf("  setArShellMaterial(material");
    const body = SOURCE.slice(start, SOURCE.indexOf("\n  }\n", start));
    expect(body).toContain(
      "showFurniture(this.group, material === undefined);",
    );
  });
});
