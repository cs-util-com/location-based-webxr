import { describe, expect, it } from "vitest";

import { refusesDevice, type TrainerDevice } from "./trainer-device.js";

/**
 * Why these tests matter: the real trainer keeps a graphics card busy for
 * a long time. Offered on a phone or tablet it runs for hours or loses the
 * card, and the window's width alone misses a phone held sideways; refused
 * on a touch laptop, the page turns away a computer that could do it.
 */

const UA = {
  androidPhone:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  androidTablet:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  iPhone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  iPad: "Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  windows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  linux:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  headset:
    "Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/38.0 Chrome/140.0.0.0 VR Safari/537.36",
} as const;

const device = (over: Partial<TrainerDevice>): TrainerDevice => ({
  narrow: false,
  mobile: undefined,
  userAgent: UA.windows,
  maxTouchPoints: 0,
  coarsePointer: false,
  ...over,
});

describe("refusesDevice with the real trainer", () => {
  it.each([
    ["an Android phone", { userAgent: UA.androidPhone, maxTouchPoints: 5 }],
    // Its browser reports `mobile: false`, so only the name gives it away.
    [
      "an Android tablet",
      { userAgent: UA.androidTablet, mobile: false, maxTouchPoints: 10 },
    ],
    // Chrome asks for desktop pages by default on large Android tablets, and
    // on any phone when told to: the name is then a Linux computer's.
    [
      "an Android tablet that calls itself a Linux computer",
      {
        userAgent: UA.linux,
        mobile: false,
        maxTouchPoints: 10,
        coarsePointer: true,
      },
    ],
    ["a headset's browser", { userAgent: UA.headset, mobile: false }],
    ["an iPhone", { userAgent: UA.iPhone, maxTouchPoints: 5 }],
    ["an iPad", { userAgent: UA.iPad, maxTouchPoints: 5 }],
    [
      "an iPad that calls itself a Macintosh",
      { userAgent: UA.mac, maxTouchPoints: 5 },
    ],
    [
      "a browser that says it is mobile",
      { userAgent: UA.linux, mobile: true, maxTouchPoints: 5 },
    ],
  ])("refuses %s in a wide window", (_name, over) => {
    expect(refusesDevice("gpu", device(over))).toBe(true);
  });

  it.each([
    ["a Windows desktop", { mobile: false }],
    ["a touch laptop", { mobile: false, maxTouchPoints: 10 }],
    ["a Mac", { userAgent: UA.mac }],
    // Some browsers report one touch point without a touch screen.
    ["a Mac with one touch point", { userAgent: UA.mac, maxTouchPoints: 1 }],
    // Its first pointer is the touchpad, a fine one.
    ["a Linux touch laptop", { userAgent: UA.linux, maxTouchPoints: 10 }],
    // Windows in tablet mode reports a coarse pointer on a full computer.
    [
      "a Windows laptop used by touch",
      { mobile: false, maxTouchPoints: 10, coarsePointer: true },
    ],
    [
      "a Linux computer with a coarse pointer and no touch screen",
      { userAgent: UA.linux, coarsePointer: true },
    ],
  ])("lets %s in", (_name, over) => {
    expect(refusesDevice("gpu", device(over))).toBe(false);
  });

  it("refuses a narrow window on any device", () => {
    expect(refusesDevice("gpu", device({ narrow: true }))).toBe(true);
  });
});

describe("refusesDevice with the practice trainer", () => {
  // Why: the practice run touches no graphics card, so only the page's
  // layout matters to it; it stays usable on a tablet or a sideways phone.
  it("follows the width alone", () => {
    const phone = { userAgent: UA.androidPhone, mobile: true };
    expect(refusesDevice("practice", device(phone))).toBe(false);
    expect(refusesDevice("practice", device({ ...phone, narrow: true }))).toBe(
      true,
    );
    expect(refusesDevice("practice", device({ narrow: true }))).toBe(true);
  });
});

describe("refusesDevice with the phone's address", () => {
  // Why: the address exists to try a phone, which is narrow, mobile and
  // touched; one rule left standing would refuse the trial it is for.
  it("lets every device in, a narrow window included", () => {
    expect(refusesDevice("phone", device({ narrow: true }))).toBe(false);
    expect(
      refusesDevice(
        "phone",
        device({
          narrow: true,
          mobile: true,
          userAgent: UA.androidPhone,
          maxTouchPoints: 5,
          coarsePointer: true,
        }),
      ),
    ).toBe(false);
  });
});
