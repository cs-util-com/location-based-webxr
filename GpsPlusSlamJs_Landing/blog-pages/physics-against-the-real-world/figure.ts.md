# `figure.ts`

**Purpose:** what all scenes share: a canvas that is drawn only while it is on
screen, and only when something changed.

## Public API

- `still: boolean`: the reader asked for less motion.
- `Figure(root, canvas)`: base class. **Throws** where there is no 2D canvas.
  - To write: `layout()` (new size), `tick(dt)` (false when nothing moves any
    more), `paint()`, `onFirstSeen()`.
  - To use: `ctx`, `w`, `h`, `density`, `seenOnce`, `touch()`.

## Invariants & assumptions

- One animation frame loop serves all scenes. It stops when none moves and wakes
  with `touch()`, a new size or scrolling.
- `still` is read once: a change of the setting takes effect with the next
  loading. To follow it at once, every scene would need a way of its own from
  the middle of its motion to its end state.
- `dt` is at most 0.05 s, so a hidden tab does not make a scene jump.
- The canvas gets the class `drawn` with its first picture; until then the still
  behind it shows.

## Example

```ts
class Lamp extends Figure { … }
new Lamp(part(document, "#lamp"), part(document, "#lamp canvas"));
```

## Tests

None: browser events and drawing, checked on the page.
