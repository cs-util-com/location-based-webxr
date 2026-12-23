import { describe, expect, it } from "vitest";

import { dist, V } from "./geometry";
import { isBlocked } from "./park";
import { LABEL_AT, SCENE_NAMES, type SceneName } from "./scenes";
import { Story } from "./story";

// Why these tests matter: every caption of the page says what the map shows.
// These tests play the scenes and check that they show it.

function play(story: Story, seconds: number): Story {
  for (let i = 0; i < seconds * 60; i++) {
    story.tick(1 / 60);
  }
  return story;
}
function sceneAfter(name: SceneName, seconds: number): Story {
  const story = new Story();
  story.enter(name);
  story.startInPlace();
  return play(story, seconds);
}
const wordsOf = (story: Story) => story.scene.say(story.facts());

describe("every scene", () => {
  it.each(SCENE_NAMES)("%s ends with the camera on its place", (name) => {
    const story = sceneAfter(name, 12);
    const { x, y, w } = story.camera;
    expect(story.scene.box).toEqual(
      [x, y, w].map((v) => expect.closeTo(v, 3) as number),
    );
    expect(Number.isFinite(story.pose.turn)).toBe(true);
    expect(isBlocked(story.me)).toBe(false);
    expect(wordsOf(story)).not.toMatch(/NaN|undefined/);
  });

  it("starts from scratch when it is played again", () => {
    const once = sceneAfter("walk", 6);
    const again = sceneAfter("walk", 9);
    again.enter("walk");
    again.startInPlace();
    expect(play(again, 6).readings).toEqual(once.readings);
  });
});

describe("what the captions promise", () => {
  it("still: twenty readings leave every direction open", () => {
    const story = sceneAfter("still", 12);
    expect(story.readings).toHaveLength(20);
    expect(story.fit.spread).toBe(Math.PI);
    expect(wordsOf(story)).toContain("any direction fits");
  });

  it("walk: twenty readings along the way close the fan", () => {
    const story = sceneAfter("walk", 14);
    expect(story.readings).toHaveLength(20);
    expect(story.fit.spread).toBeLessThan(0.4);
    expect(story.isOver).toBe(true);
  });

  it("align: the phone's track ends on the real steps", () => {
    const story = sceneAfter("align", 8);
    expect(story.pose.turn).toBeCloseTo(0.95, 2);
    expect(dist(story.pose.shift, story.origin)).toBeLessThan(0.05);
  });

  it("glass: the point is far out beside the front, near when away", () => {
    const story = sceneAfter("glass", 9);
    expect(story.isNearGlass).toBe(true);
    expect(story.facts().error).toBeGreaterThan(15);
    story.touch();
    story.target = V(47, 50);
    play(story, 8);
    expect(story.isNearGlass).toBe(false);
    expect(story.facts().error).toBeLessThan(10);
  });

  it("solid and snap: only snapping moves the label", () => {
    expect(sceneAfter("solid", 6).label).toEqual(LABEL_AT);
    const story = sceneAfter("snap", 4);
    expect(dist(story.label, LABEL_AT)).toBeGreaterThan(0.2);
    story.isSnapping = false;
    expect(dist(play(story, 2).label, LABEL_AT)).toBeLessThan(0.01);
  });

  it("median: the stray reading pulls the mean, not the median", () => {
    const { meanError, medianError } = sceneAfter("median", 6).facts();
    expect(meanError).toBeGreaterThan(medianError * 2);
  });

  it("code: it is scanned by itself after a while", () => {
    expect(sceneAfter("code", 3).scanned).toBe(0);
    expect(sceneAfter("code", 6).scanned).toBe(1);
  });
});

describe("the reader", () => {
  it("takes over: the scene no longer walks by itself", () => {
    const story = sceneAfter("hero", 2);
    story.touch();
    const { x, y } = story.me;
    play(story, 3);
    expect(story.me).toMatchObject({ x, y });
    expect(story.isOver).toBe(true);
  });

  it("walks to a place and stops there", () => {
    const story = sceneAfter("hero", 1);
    story.touch();
    story.target = V(40, 60);
    play(story, 6);
    expect(dist(story.me, V(40, 60))).toBeLessThan(0.05);
    expect(story.target).toBeNull();
  });

  it("does not get into the pond", () => {
    const story = sceneAfter("hero", 1);
    story.touch();
    story.hold(true);
    story.target = V(27, 38);
    expect(isBlocked(story.target)).toBe(true);
    expect(isBlocked(play(story, 6).me)).toBe(false);
  });
});
