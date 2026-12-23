# trainer-device.ts

## Purpose

Decides whether the splat trainer page turns a device away, so the real
trainer never starts on a phone or tablet unasked. Pure: the page's entry
(`splat-main.ts`) reads the values from the browser.

## Public API

- `refusesDevice(trainer, device) -> boolean` - true when the page
  refuses. `trainer` is `trainerChoiceFrom(...).trainer`. Never throws.
- `TrainerDevice` - `{ narrow, mobile, userAgent, maxTouchPoints,
coarsePointer }`: `narrow` is the width query's answer, `mobile` is
  `navigator.userAgentData?.mobile` (undefined where the browser lacks it),
  `coarsePointer` is the answer to `(pointer: coarse)`.

## Rules

- `phone` (the address `?trainer=phone`) refuses nothing, a narrow window
  included: whoever types it means to try the device.
- A narrow window is refused for both other trainers.
- The practice trainer follows the width alone: it uses no graphics card.
- The real trainer is also refused when any of these holds:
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
- Touch alone refuses nothing: a Windows or Linux touch laptop is let in.
  A coarse pointer counts only next to the Linux name: a Windows laptop in
  tablet mode has one too.

## Known gaps

- An Android tablet asking for desktop pages with a mouse or touchpad
  attached may report a fine pointer. It is then let in.
- What such a tablet reports for `(pointer: coarse)` follows from the
  standard; it was not read on a device.
- A Linux 2-in-1 used without its keyboard has touch and a coarse pointer,
  so it is refused although it is a computer. With the keyboard attached it
  is let in.
- A Windows tablet reads as a Windows laptop and is let in.

## Examples

```ts
refusesDevice("gpu", {
  narrow: false,
  mobile: undefined,
  userAgent: navigator.userAgent,
  maxTouchPoints: navigator.maxTouchPoints,
  coarsePointer: matchMedia("(pointer: coarse)").matches,
});
```

## Tests

`trainer-device.test.ts`: phones and tablets refused in a wide window (the
Android tablet that says `mobile: false`, the one that calls itself a Linux
computer and the iPad that calls itself a Macintosh among them), desktops and touch laptops let in, a narrow window
always refused, every device let in with the phone's address, and the practice trainer following the width alone. The
e2e `playwright-tests/splat-trainer.spec.js` opens the page as a phone held
sideways, and as a Linux computer with a touch screen, with a coarse and
with a fine pointer.
