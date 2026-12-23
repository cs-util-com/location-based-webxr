# `phone.ts`

**Purpose:** what stands on the drawn phone: its state in a few words, one
button, and the brackets around the printed code.

## Public API

- `createPhoneScreen(find): PhoneScreen`: `find` returns an element of
  `page.html` by id and throws when it is missing.
  - `say(words, tone?, aloud = true)`: the state, also for screen readers.
  - `offer(icon, words, { tone?, hold? })`, `offerNothing()`: the button.
  - `invite(isOn)`: the button pulses three times.
  - `isHold()`: the button is one to be held down.
  - `lock(locked)`, `frameCode(at)`: the brackets; `null` hides them.

## Invariants & assumptions

- **The phone shows words, never metres**: the movements are made up.
- Every state is also text in a live region, except those that change while the
  reader walks.
- Text is written with `textContent`, and only when it has changed.

## Example

```ts
phone.offer("slip", "Make it slip", { tone: "slip" });
phone.say("Everything jumped", "slip");
```

## Tests

None of its own; `story.test.ts` checks what the scenes say through this
interface.
