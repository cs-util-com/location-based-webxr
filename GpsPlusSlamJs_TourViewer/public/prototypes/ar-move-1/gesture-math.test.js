// Tests for the pure maths of the AR gesture prototype (ar-move-1): pinch
// size, twist angle, the minimum touch size for far items, the height drag,
// the URL variants and the start button's states. The page imports the same
// modules without a build.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  ELEVATION_MAX_M,
  SIZE_MAX_M,
  SIZE_MIN_M,
  addTwist,
  createPointerHolder,
  fingersStartOnItem,
  floorOrigin,
  formatMetres,
  liftForScreenY,
  ndcYAfterDrag,
  parseVariant,
  pickItem,
  pinchSize,
  projectedRadiusPx,
  touchRadiusPx,
  twistDelta,
  twistPastDeadZone,
  viewDistances,
} from "./gesture-math.js";
import { startWithFeedback } from "./start-button.js";

describe("pinchSize", () => {
  it("scales the size by the ratio of finger distances", () => {
    // Why this test matters: the pinch must feel like stretching the item,
    // so fingers twice as far apart give twice the size, not a fixed step.
    expect(pinchSize(2, 100, 200)).toBeCloseTo(4);
    expect(pinchSize(2, 200, 100)).toBeCloseTo(1);
  });

  it("stays inside the sensible bounds", () => {
    // Why this test matters: a picture of 0 m cannot be picked again, and
    // one of 500 m covers the whole view; both would strand the tester.
    expect(pinchSize(1, 100, 1)).toBe(SIZE_MIN_M);
    expect(pinchSize(10, 10, 1000)).toBe(SIZE_MAX_M);
  });

  it("keeps the size when the fingers start on one spot", () => {
    // Why this test matters: two touches landing on one pixel give a start
    // distance of 0, and dividing by it would make the size Infinity or NaN.
    expect(pinchSize(3, 0, 120)).toBe(3);
    expect(pinchSize(3, 0.5, 120)).toBe(3);
  });
});

describe("twistDelta", () => {
  it("is positive for a clockwise twist on the screen", () => {
    // Why this test matters: the page turns the item the way the fingers
    // turn; a sign error turns a pin against the hand. Screen y points down,
    // so a quarter turn clockwise takes the second finger from right to below.
    const d = twistDelta(
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 100 },
    );
    expect(d).toBeCloseTo(Math.PI / 2);
  });

  it("wraps across the half turn instead of jumping a full turn", () => {
    // Why this test matters: the finger angle passes from +179 to -179
    // degrees during a twist; without wrapping the pin would spin once.
    const a = { x: 0, y: 0 };
    const b0 = { x: -100, y: 1 };
    const b1 = { x: -100, y: -1 };
    expect(Math.abs(twistDelta(a, b0, a, b1))).toBeLessThan(0.05);
  });
});

describe("addTwist", () => {
  it("keeps counting past a half turn", () => {
    // Why this test matters: measured from the gesture's start, a twist of
    // 200 degrees wraps to -160 and the item snaps the other way; summing the
    // change between frames keeps the turn continuous however far it goes.
    const a = { x: 0, y: 0 };
    const at = (deg) => {
      const r = (deg * Math.PI) / 180;
      return { x: 100 * Math.cos(r), y: 100 * Math.sin(r) };
    };
    expect(twistDelta(a, at(0), a, at(200))).toBeCloseTo((-160 * Math.PI) / 180);
    let total = 0;
    for (let deg = 20; deg <= 200; deg += 20) {
      total = addTwist(total, a, at(deg - 20), a, at(deg));
    }
    expect(total).toBeCloseTo((200 * Math.PI) / 180);
  });
});

describe("floorOrigin", () => {
  it("puts the scene's origin on the floor under the phone", () => {
    // Why this test matters: the items' distances are meant from the tester;
    // measured from the floor hit, which lies a metre or more ahead of a phone
    // tilted down, the "3 m" model would stand about 4.4 m away.
    expect(floorOrigin({ x: 1, y: 1.4, z: 2 }, { x: 1.3, y: 0.1, z: 0.6 })).toEqual({
      x: 1,
      y: 0.1,
      z: 2,
    });
  });
});

describe("the height bound", () => {
  it("is the same for the slider and the handle", () => {
    // Why this test matters: the two height variants are compared against
    // each other, so the sheet's slider must reach as high as the handle.
    const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
    const max = /id="height-slider"[^>]*\bmax="([^"]+)"/.exec(html)?.[1];
    expect(Number(max)).toBe(ELEVATION_MAX_M);
  });
});

describe("twistPastDeadZone", () => {
  it("ignores small twists and starts from zero after the dead zone", () => {
    // Why this test matters: two fingers never stay perfectly parallel in a
    // pinch, so without a dead zone every pinch would also turn the item; and
    // starting from zero past it avoids a jump when the turn engages.
    const dz = 0.1;
    expect(twistPastDeadZone(0.05, dz)).toBe(0);
    expect(twistPastDeadZone(-0.09, dz)).toBe(0);
    expect(twistPastDeadZone(0.3, dz)).toBeCloseTo(0.2);
    expect(twistPastDeadZone(-0.3, dz)).toBeCloseTo(-0.2);
  });
});

describe("projectedRadiusPx and touchRadiusPx", () => {
  it("shrinks with distance", () => {
    // Why this test matters: the far picture and pin are the case the page
    // studies, so their on-screen size must follow the camera's projection.
    // projY 2 is a vertical field of view of about 53 degrees.
    const near = projectedRadiusPx(1, 3, 2, 800);
    const far = projectedRadiusPx(1, 20, 2, 800);
    expect(near).toBeCloseTo(266.67, 1);
    expect(far).toBeCloseTo(40, 5);
  });

  it("never lets a far item's touch target drop below the minimum", () => {
    // Why this test matters: a pin 10 m away is a few pixels wide; without
    // a minimum touch size a fingertip cannot hit it at all.
    expect(touchRadiusPx(4, 32)).toBe(32);
    expect(touchRadiusPx(120, 32)).toBe(120);
  });
});

describe("pickItem", () => {
  const model = { id: "model", x: 200, y: 400, r: 150 };
  const pin = { id: "pin", x: 260, y: 380, r: 3 };

  it("picks a small far item inside a near item's target when tapped on it", () => {
    // Why this test matters: the pin at 10 m can sit on screen in front of
    // the model at 3 m; the closer the tap is to an item's centre relative to
    // its target, the better it matches, so the tiny pin is still pickable.
    expect(pickItem([model, pin], { x: 262, y: 382 }, 32)).toBe("pin");
  });

  it("picks the near item when the tap is on its centre", () => {
    // Why this test matters: the enlarged far target must not steal taps
    // that clearly aim at the item in front.
    expect(pickItem([model, pin], { x: 205, y: 405 }, 32)).toBe("model");
  });

  it("returns null for a tap on empty floor", () => {
    // Why this test matters: a tap on empty floor lets go of the selection.
    expect(pickItem([model, pin], { x: 20, y: 20 }, 32)).toBeNull();
  });

  it("skips items behind the camera", () => {
    // Why this test matters: a point behind the camera projects mirrored
    // onto the screen, so a tap could pick an item the tester cannot see.
    expect(
      pickItem([{ ...pin, behind: true }], { x: 260, y: 380 }, 32),
    ).toBeNull();
  });
});

describe("fingersStartOnItem", () => {
  it("needs both fingers inside the item's two-finger target", () => {
    // Why this test matters: the `twofinger=item` variant only takes a pinch
    // whose two fingers both start on the selected item.
    const item = { x: 100, y: 100, r: 10 };
    const a = { x: 40, y: 100 };
    const b = { x: 160, y: 100 };
    expect(fingersStartOnItem(item, [a, b], 80)).toBe(true);
    expect(fingersStartOnItem(item, [a, { x: 300, y: 100 }], 80)).toBe(false);
  });
});

describe("liftForScreenY", () => {
  /** The screen height (NDC y) of a view-space point, as the camera draws it. */
  const ndcY = (v, projY) => (projY * v.y) / -v.z;

  it("puts the item's centre where the finger is with a level phone", () => {
    // Why this test matters: the height handle feels attached only when the
    // item's image follows the finger.
    const centre = { y: 0, z: -3 };
    const lift = liftForScreenY(centre, { y: 1, z: 0 }, 2, 0.1);
    expect(lift).toBeCloseTo(0.15);
    expect(ndcY({ y: centre.y + lift, z: centre.z }, 2)).toBeCloseTo(0.1);
  });

  it("still follows the finger with the phone tilted down", () => {
    // Why this test matters: a creator looks down at a model on the floor; a
    // lift converted at the item's depth alone overshoots there (about 119 px
    // of image movement for 100 px of drag at 45 degrees).
    const s = Math.SQRT1_2;
    const up = { y: s, z: s };
    const centre = { y: -0.5, z: -3 };
    const target = ndcY(centre, 2) + 0.25;
    const lift = liftForScreenY(centre, up, 2, target);
    const moved = { y: centre.y + lift * up.y, z: centre.z + lift * up.z };
    expect(ndcY(moved, 2)).toBeCloseTo(target);
  });

  it("gives no lift past the point where verticals meet on screen", () => {
    // Why this test matters: tilted down 60 degrees, the vanishing point of
    // vertical lines (NDC y about -0.92 here) is on screen; a finger dragged
    // past it would solve to a point behind the camera, and the height clamp
    // would throw the model up to its maximum.
    const up = { y: 0.5, z: Math.sqrt(3) / 2 };
    const centre = { y: -0.3, z: -1 };
    expect(liftForScreenY(centre, up, 1.6, -0.98)).toBeNull();
    expect(liftForScreenY(centre, up, 1.6, -0.9)).toBeLessThan(0);
  });

  it("gives no lift when the up axis points along the view", () => {
    // Why this test matters: looking straight down, lifting does not move the
    // image vertically, and solving for it would divide by zero.
    expect(liftForScreenY({ y: 0, z: -3 }, { y: 0, z: 0 }, 2, 0.1)).toBeNull();
  });
});

describe("viewDistances", () => {
  it("tells the depth from the straight-line distance", () => {
    // Why this test matters: the card's "away" must not change when the
    // phone only turns; depth does, the straight-line distance does not.
    expect(viewDistances({ x: 3, y: 0, z: -4 })).toEqual({ depth: 4, range: 5 });
  });
});

describe("createPointerHolder", () => {
  it("lets one finger hold the height drag", () => {
    // Why this test matters: a second finger on the handle must neither start
    // a second drag nor end the first one when it lifts.
    const holder = createPointerHolder();
    expect(holder.claim(1)).toBe(true);
    expect(holder.claim(2)).toBe(false);
    expect(holder.holds(2)).toBe(false);
    expect(holder.release(2)).toBe(false);
    expect(holder.holds(1)).toBe(true);
    expect(holder.release(1)).toBe(true);
    expect(holder.claim(2)).toBe(true);
  });
});

describe("ndcYAfterDrag", () => {
  it("moves the target up when the finger moves up", () => {
    // Why this test matters: screen pixels grow downwards and NDC upwards,
    // so a sign error would sink the model while the finger lifts it.
    expect(ndcYAfterDrag(0, -200, 800)).toBeCloseTo(0.5);
    expect(ndcYAfterDrag(0.5, 400, 800)).toBeCloseTo(-0.5);
  });
});

describe("formatMetres", () => {
  it("shows centimetres below one metre and decimetres above", () => {
    // Why this test matters: the size label is what the tester reads while
    // pinching; 0.2 m must not show as "0 m" and 12 m needs no false detail.
    expect(formatMetres(0.234)).toBe("0.23 m");
    expect(formatMetres(2.46)).toBe("2.5 m");
    expect(formatMetres(12.3)).toBe("12 m");
  });
});

describe("parseVariant", () => {
  it("reads both switches", () => {
    // Why this test matters: every variant is one exact link, so the URL is
    // the only way the tester picks what to try.
    expect(parseVariant("?height=sheet&twofinger=item")).toEqual({
      height: "sheet",
      twofinger: "item",
      unknown: [],
    });
  });

  it("falls back to the defaults and names a value it does not know", () => {
    // Why this test matters: a mistyped link must still load a working page,
    // and the start screen says which value was ignored.
    expect(parseVariant("?height=slider&twofinger=")).toEqual({
      height: "handle",
      twofinger: "anywhere",
      unknown: ["height=slider", "twofinger="],
    });
    expect(parseVariant("")).toEqual({
      height: "handle",
      twofinger: "anywhere",
      unknown: [],
    });
  });
});

describe("startWithFeedback", () => {
  function fakeButton() {
    return { textContent: "Start AR", disabled: false };
  }

  it("shows the in-progress state while the session starts", async () => {
    // Why this test matters: asking for the camera can take a second or more;
    // a button that does not change invites a second tap.
    const button = fakeButton();
    let seen = null;
    await startWithFeedback(button, async () => {
      seen = { text: button.textContent, disabled: button.disabled };
    });
    expect(seen).toEqual({ text: "Starting AR...", disabled: true });
  });

  it("restores the button after a successful start", async () => {
    // Why this test matters: after the session ends the same button starts it
    // again, so it must not stay disabled.
    const button = fakeButton();
    const result = await startWithFeedback(button, async () => {});
    expect(result).toEqual({ ok: true });
    expect(button).toEqual({ textContent: "Start AR", disabled: false });
  });

  it("reverts and returns the reason when the start fails", async () => {
    // Why this test matters: a refused camera or a phone without AR must say
    // why and leave a button that can be tried again.
    const button = fakeButton();
    const result = await startWithFeedback(button, async () => {
      throw new Error("NotSupportedError: immersive-ar");
    });
    expect(result).toEqual({
      ok: false,
      message: "NotSupportedError: immersive-ar",
    });
    expect(button).toEqual({ textContent: "Start AR", disabled: false });
  });
});
