# `hotkeys.ts`

**Purpose:** one keyboard-shortcut registry for the whole demo, so three
independent stages cannot silently claim the same key.

## Public API

- `new HotkeyRegistry(root: Document)` — attaches one `keydown` listener.
- `add(hotkey: { key, description, handler }): void` — **throws** if the key is
  already registered.
- `bindings(): readonly Hotkey[]` — registration order, for the help overlay.
- `dispose(): void` — removes the listener and clears the table.

## Invariants & assumptions

- **A duplicate key is a startup error, not a runtime surprise.** Two features
  claiming `t` is silent otherwise: both handlers run, or one shadows the other
  by registration order, and the symptom ("the preset key sometimes moves the
  sun") cannot be attributed from the outside.
- **Keys are case-sensitive.** `t` and `T` are separate bindings, because
  "step forward" / "step back" is the obvious pair.
- **Nothing fires while the user is typing** — `<input>`, `<textarea>`,
  `<select>` (native type-to-jump is typing) or any `contenteditable`.
  **Except non-text inputs** (range, checkbox, radio, buttons, colour): they
  take no typed text, so a shortcut still works after the sun's time slider
  or a layer checkbox took focus.
- **Modified presses belong to the browser.** Ctrl/Meta/Alt combinations are
  ignored so `Ctrl+T` still opens a tab.
- **A throwing handler is logged, not propagated.** An exception escaping a DOM
  listener is unattributable at the call site.

## Why it exists at all

Time of day, look presets and the event clock all need shortcuts, so a single
shared registry prevents silent key collisions.

## Examples

```ts
const hotkeys = new HotkeyRegistry(document);
hotkeys.add({
  key: "t",
  description: "step the sun forward",
  handler: () => moveSun(stepSun(sunInstant, sunPlace, 1)),
});
```

## Tests

- `hotkeys.test.ts` (jsdom) — dispatch, duplicate rejection, case sensitivity,
  the three typing contexts, modified presses, disposal, `bindings()` order, and
  a throwing handler not affecting the next press.
