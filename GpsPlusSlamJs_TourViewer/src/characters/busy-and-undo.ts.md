# busy-and-undo.ts

**Purpose:** two small UI pieces of the pages with characters (the character maker and the Tour Editor's panel): a button's in-progress state while an async action runs, and an Undo offer that lapses.

## Public API

- `busy(button, label, work)`: disables the button and shows `label` and `aria-busy` while `work` runs; restores the idle label when the last overlapping run settles, on success or failure, and then has the keyboard focus again if it had it and nothing else took it. Returns the result of `work` or rethrows its error.
- `offerUndo(box, message, undo, gone?)`: shows the message with an Undo button in `box`, replacing an earlier offer; Undo runs once. The offer lingers 6 s (module-private `UNDO_LINGER_MS`). `gone` runs once when Undo can no longer be pressed: after that time, or when a newer offer takes the place. It never runs after Undo, and not when the page closes before.
- `endOffer(box)`: takes the offer of `box` away now, as if its time were over, so `gone` runs. Does nothing without one.

## Tests

`busy-and-undo.test.ts` (jsdom: the transitional and final states on success and failure, overlapping runs, the lapse, an offer that is ended early, Undo running once).
