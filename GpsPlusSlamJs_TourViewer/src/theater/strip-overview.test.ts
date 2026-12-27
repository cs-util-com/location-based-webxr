// @vitest-environment jsdom
/**
 * Why these tests matter: a play of minutes is found again only here. A
 * window that jumps when it is touched, or an end that takes the other one
 * along, loses the place that was looked at.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { lanesOf } from "./speech-lanes";
import { createStripCamera, type StripCamera } from "./strip-camera";
import { createOverview, type Overview } from "./strip-overview";

/** 100 s on 200 px: half a pixel is a second, so 2 px a second. */
const WIDE_PX = 200;
let camera: StripCamera;
let overview: Overview;
const on = {
  isBusy: vi.fn<() => boolean>(() => false),
  down: vi.fn<() => void>(),
  play: vi.fn<(s: number) => void>(),
  rest: vi.fn<(isTaken: boolean) => void>(),
};
const finger = (type: string, clientX: number, pointerId = 1): void => {
  const event = new MouseEvent(type, { clientX, bubbles: true });
  overview.element.dispatchEvent(Object.assign(event, { pointerId }));
};
const drag = (from: number, to: number): void => {
  finger("pointerdown", from);
  finger("pointermove", to);
  finger("pointerup", to);
};
const seen = () => {
  const { start, perS } = camera.view();
  return [start, start + camera.room().wide / perS];
};
const shown = () =>
  overview.element.querySelector<HTMLElement>(".window")!.style;

beforeEach(() => {
  vi.clearAllMocks();
  HTMLElement.prototype.setPointerCapture = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, WIDE_PX, 40),
  );
  camera = createStripCamera(() => true);
  camera.fit(100, 300);
  // The window is from 80 to 120 px.
  camera.look({ start: 40, perS: 15 });
  overview = createOverview(camera, on);
});

describe("the window", () => {
  it("is where the lanes are", () => {
    overview.frame(0);
    expect(shown().translate).toBe("80.0px 0");
    expect(shown().width).toBe("40px");
  });

  it("is slid, and shows the same length elsewhere", () => {
    drag(100, 120);
    expect(seen()).toEqual([50, 70]);
    expect(on.play).not.toHaveBeenCalled();
    expect(on.rest).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    ["left", 78, 58, [30, 60]],
    ["right", 122, 142, [40, 70]],
  ])("is pulled at its %s end, and the other one stays", (_, from, to, is) => {
    drag(from, to);
    expect(seen()[0]).toBeCloseTo(is[0]!, 6);
    expect(seen()[1]).toBeCloseTo(is[1]!, 6);
  });

  it("comes to a finger that slides beside it", () => {
    drag(10, 30);
    expect(seen()).toEqual([5, 25]);
  });

  it("is never too narrow for a finger", () => {
    camera.look({ start: 50, perS: 150 });
    overview.frame(0);
    // 2 s are 4 px: it is drawn around their middle.
    expect(shown().width).toBe("36px");
    expect(shown().translate).toBe("84.0px 0");
  });
});

describe("a tap", () => {
  it.each([20, 100])("plays from the second at %s px", (x) => {
    finger("pointerdown", x);
    expect(on.down).toHaveBeenCalledOnce();
    expect(overview.isDown()).toBe(true);
    finger("pointermove", x + 2);
    finger("pointerup", x + 2);
    expect(on.play).toHaveBeenCalledExactlyOnceWith(x / 2);
    expect(seen()).toEqual([40, 60]);
    expect(overview.isDown()).toBe(false);
  });

  it("plays nothing when the phone takes the finger away", () => {
    finger("pointerdown", 20);
    finger("pointercancel", 20);
    expect(on.play).not.toHaveBeenCalled();
    expect(on.rest).toHaveBeenCalledExactlyOnceWith(true);
  });

  // Why this test matters: a thumb on it moved the lanes under a finger that
  // pulls a speech, and the speech jumped by seconds.
  it("takes no finger while another one is on the lanes", () => {
    on.isBusy.mockReturnValueOnce(true);
    const before = seen();
    drag(100, 120);
    expect(seen()).toEqual(before);
    on.isBusy.mockReturnValueOnce(true);
    drag(10, 10);
    expect(on.play).not.toHaveBeenCalled();
    expect(on.down).not.toHaveBeenCalled();
  });

  it("is not disturbed by a second finger", () => {
    finger("pointerdown", 20);
    finger("pointerdown", 180, 2);
    finger("pointermove", 150, 2);
    finger("pointerup", 150, 2);
    expect(on.play).not.toHaveBeenCalled();
    finger("pointerup", 20);
    expect(on.play).toHaveBeenCalledExactlyOnceWith(10);
  });
});

it("draws who speaks when, on their takes, paler for who is muted", () => {
  const take = { takeId: "k", actorId: "king", startS: 10, lengthS: 40 };
  const lanes = lanesOf([{ ...take, shownS: 40 }], {
    k: [{ fromS: 10, toS: 15 }],
  });
  const lane = { actorId: "king", colour: "red", isMuted: true };
  const other = { actorId: "owl", colour: "blue", isMuted: false };
  overview.draw([lane, other], { takes: [], lanes });
  const [row, empty] = overview.element.querySelectorAll<HTMLElement>(".row");
  const spans = [...row!.querySelectorAll("i")].map(({ style }) => [
    style.left,
    style.width,
  ]);
  expect(spans).toEqual([
    ["10%", "40%"],
    ["20%", "5%"],
  ]);
  expect(row!.className).toBe("row muted");
  expect(empty!.children).toHaveLength(0);
});
