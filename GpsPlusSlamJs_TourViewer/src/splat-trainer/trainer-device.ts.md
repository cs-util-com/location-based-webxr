# trainer-device.ts

## Purpose

Decides whether the splat trainer page turns a device away, so the real
trainer never starts on a phone or tablet. Pure: the page's entry
(`splat-main.ts`) reads the values from the browser.

## Public API

- `refusesDevice(trainer, device) -> boolean` - true when the page
  refuses. `trainer` is `trainerChoiceFrom(...).trainer`. Never throws.
- `TrainerDevice` - `{ narrow, mobile, userAgent, maxTouchPoints }`:
  `narrow` is the width query's answer, `mobile` is
  `navigator.userAgentData?.mobile` (undefined where the browser lacks it).

## Rules

- A narrow window is refused for both trainers.
- The practice trainer follows the width alone: it uses no graphics card.
- The real trainer is also refused when any of these holds:
  - `mobile` is true;
  - the user agent names Android, iPhone or iPad (an Android tablet
    reports `mobile: false`, so the name is needed);
  - the user agent names a Macintosh and there is more than one touch
    point: an iPad asking for desktop pages, its default. No Mac has a
    touch screen.
- Touch alone refuses nothing: a Windows or Linux touch laptop is let in.

## Known gaps

- A phone or tablet browser set to "desktop site" hides what it is: on
  Android the user agent then names Linux and `mobile` is false. In a wide
  window it is let in.
- A Windows tablet reads as a Windows laptop and is let in.

## Examples

```ts
refusesDevice("gpu", {
  narrow: false,
  mobile: undefined,
  userAgent: navigator.userAgent,
  maxTouchPoints: navigator.maxTouchPoints,
});
```

## Tests

`trainer-device.test.ts`: phones and tablets refused in a wide window (the
Android tablet that says `mobile: false` and the iPad that calls itself a
Macintosh among them), desktops and touch laptops let in, a narrow window
always refused, and the practice trainer following the width alone. The
e2e `playwright-tests/splat-trainer.spec.js` opens the page as a phone held
sideways.
