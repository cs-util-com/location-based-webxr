// @vitest-environment jsdom
/**
 * Why these tests matter: the hand that holds the phone touches the picture
 * too. A finger that only rests, slips or is taken away by the browser must
 * not move a figure, and two fingers that size it must not also turn it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { onRoom, type RoomAsks } from "./room-touch";

const asks = {
  tap: vi.fn<RoomAsks["tap"]>(),
  grab: vi.fn<RoomAsks["grab"]>(),
  drag: vi.fn<RoomAsks["drag"]>(),
  drop: vi.fn<RoomAsks["drop"]>(),
  pinch: vi.fn<RoomAsks["pinch"]>(),
  size: vi.fn<RoomAsks["size"]>(),
  pinched: vi.fn<RoomAsks["pinched"]>(),
  cancel: vi.fn<RoomAsks["cancel"]>(),
};
let area: HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  asks.grab.mockReturnValue(true);
  asks.pinch.mockReturnValue(true);
  area = document.createElement("div");
  area.setPointerCapture = vi.fn();
  area.getBoundingClientRect = () => new DOMRect(10, 20, 400, 800);
  onRoom(area, asks);
});

function touch(type: string, id: number, x: number, y: number): void {
  const event = new MouseEvent(type, { clientX: x + 10, clientY: y + 20 });
  const pointer = { pointerId: id, isPrimary: id === 1 };
  area.dispatchEvent(Object.assign(event, pointer));
}
const down = (id: number, x: number, y: number) =>
  touch("pointerdown", id, x, y);
const move = (id: number, x: number, y: number) =>
  touch("pointermove", id, x, y);
const up = (id: number, x = 0, y = 0) => touch("pointerup", id, x, y);
const seen = (x: number, y: number) => ({ x, y, width: 400, height: 800 });

describe("one finger", () => {
  it("that hardly moves is a tap where it landed", () => {
    down(1, 100, 200);
    move(1, 105, 204);
    up(1);
    expect(asks.tap).toHaveBeenCalledExactlyOnceWith(seen(100, 200));
    expect(asks.grab).not.toHaveBeenCalled();
  });

  it("drags what it landed on, up to where it is lifted", () => {
    down(1, 100, 200);
    move(1, 120, 200);
    move(1, 150, 210);
    up(1);
    expect(asks.grab).toHaveBeenCalledExactlyOnceWith(seen(100, 200));
    expect(asks.drag.mock.calls).toEqual([[seen(120, 200)], [seen(150, 210)]]);
    expect(asks.drop).toHaveBeenCalledOnce();
    expect(asks.tap).not.toHaveBeenCalled();
  });

  it("that landed on nothing drags nothing and is no tap either", () => {
    asks.grab.mockReturnValue(false);
    down(1, 100, 200);
    move(1, 150, 200);
    move(1, 160, 200);
    up(1);
    expect(asks.grab).toHaveBeenCalledOnce();
    expect(asks.drag).not.toHaveBeenCalled();
    expect(asks.drop).not.toHaveBeenCalled();
    expect(asks.tap).not.toHaveBeenCalled();
  });

  it.each(["pointercancel", "lostpointercapture"])(
    "means nothing after %s",
    (type) => {
      down(1, 100, 200);
      move(1, 150, 200);
      touch(type, 1, 150, 200);
      expect(asks.cancel).toHaveBeenCalledOnce();
      expect(asks.drop).not.toHaveBeenCalled();
      down(1, 100, 200);
      touch(type, 1, 100, 200);
      expect(asks.tap).not.toHaveBeenCalled();
    },
  );
});

describe("two fingers", () => {
  /** On the two ends of a level line of 100 px. */
  const land = () => {
    down(1, 100, 200);
    down(2, 200, 200);
  };
  const last = () => asks.size.mock.lastCall!;

  it("size by how far they go apart, once, and do not turn", () => {
    land();
    move(2, 300, 205);
    expect(last()[0]).toBeCloseTo(2 / Math.exp(0.04), 2);
    expect(last()[1]).toBe(0);
    up(2);
    move(1, 50, 200);
    up(1);
    expect(asks.pinched).toHaveBeenCalledOnce();
    expect(asks.tap).not.toHaveBeenCalled();
    expect(asks.grab).not.toHaveBeenCalled();
  });

  it("turn clockwise by more than half a turn, and do not size", () => {
    land();
    for (let deg = 10; deg <= 270; deg += 10) {
      const a = (deg * Math.PI) / 180;
      move(2, 100 + 100 * Math.cos(a), 200 + 100 * Math.sin(a));
    }
    const [times, turn] = last();
    expect(times).toBeCloseTo(1, 9);
    expect(turn).toBeCloseTo(1.5 * Math.PI - 0.12, 6);
  });

  it("make what one finger dragged final, and go on from there", () => {
    down(1, 100, 200);
    move(1, 150, 200);
    down(2, 250, 200);
    expect(asks.drop.mock.invocationCallOrder[0]).toBeLessThan(
      asks.pinch.mock.invocationCallOrder[0]!,
    );
  });

  it("mean nothing where nobody is at hand", () => {
    asks.pinch.mockReturnValue(false);
    land();
    move(2, 300, 200);
    up(2);
    up(1);
    expect(asks.size).not.toHaveBeenCalled();
    expect(asks.pinched).not.toHaveBeenCalled();
  });

  it("begin anew when the browser forgot to say that they went", () => {
    land();
    down(1, 100, 200);
    expect(asks.pinched).toHaveBeenCalledOnce();
    up(1);
    expect(asks.tap).toHaveBeenCalledOnce();
  });
});
