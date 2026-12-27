# trainer-device.ts

## Purpose

Tells a phone, a tablet or a headset from a computer, so that the splat
trainer page trains with settings that fit the device's memory. Pure: the
page's entry (`splat-main.ts`) reads the values from the browser.

## Public API

- `isHandheld(device) -> boolean`. Never throws.
- `TrainerDevice` - `{ mobile, userAgent, maxTouchPoints, coarsePointer }`:
  `mobile` is `navigator.userAgentData?.mobile` (undefined where the browser
  lacks it), `coarsePointer` is the answer to `(pointer: coarse)`.

## Rules

- True when any of these holds:
  - `mobile` is true;
  - the user agent names Android, iPhone, iPad or a Quest headset's browser
    (an Android tablet reports `mobile: false`, so the name is needed);
  - the user agent names a Macintosh and there is more than one touch
    point: an iPad asking for desktop pages, its default. No Mac has a
    touch screen;
  - the user agent names a Linux computer, there is more than one touch
    point and the first pointer is coarse: an Android browser asking for
    desktop pages. Chrome does so by default on
    [large tablets](https://developer.chrome.com/blog/desktop-mode).
- The window's width decides nothing: a phone held sideways is wide, and a
  computer's window can be narrow.
- Touch alone decides nothing: a Windows or Linux touch laptop is a computer.
  A coarse pointer counts only next to the Linux name: a Windows laptop in
  tablet mode has one too.

## Known gaps

- An Android tablet asking for desktop pages with a mouse or touchpad
  attached may report a fine pointer. It then gets a computer's settings;
  `?trainer=phone` gives it a phone's.
- What such a tablet reports for `(pointer: coarse)` follows from the
  standard; it was not read on a device.
- A Linux 2-in-1 used without its keyboard has touch and a coarse pointer,
  so it gets a phone's settings although it is a computer.
- A Windows tablet reads as a Windows laptop, and a ChromeOS tablet as a
  computer.

## Examples

```ts
isHandheld({
  mobile: undefined,
  userAgent: navigator.userAgent,
  maxTouchPoints: navigator.maxTouchPoints,
  coarsePointer: matchMedia("(pointer: coarse)").matches,
});
```

## Tests

`trainer-device.test.ts`: phones, tablets and a headset (the Android tablet
that says `mobile: false`, the one that calls itself a Linux computer and the
iPad that calls itself a Macintosh among them), desktops and touch laptops. The
e2e `playwright-tests/splat-trainer.spec.js` reads the settings line of the
run's log on a phone, on a Linux computer with a touch screen, with a coarse
and with a fine pointer, and in a computer's narrow window.
