# `stage.ts`

**Purpose:** the stage behind or above the text. It owns every number that moves
and draws only when one of them has changed.

## Public API

- `createStage({ element, article, phone, isWide, isStill }): Stage`
  - `pose`: may be changed directly; call `touch()` after it.
  - `move`, `drop`: see `motion.ts`.
  - `touch()`: draws the next picture. `look()`: the view of the pose now.
  - `onPicture(run)`: runs before each picture until it is replaced; `null`
    stops it.
  - `start(render)`: from now on the scene is drawn.

It does not throw; an error of `render` is not caught.

## Invariants & assumptions

- **At rest nothing is drawn**, so a page that is only read costs no battery.
- Nothing is drawn while the stage has no size, such as when it is hidden.
- At most 3.4 million pixels and a device ratio of 2.
- The size follows the element and the article through a `ResizeObserver`.

## Example

```ts
stage.start(render);
void stage.move({ aim: 0.5 }, 600);
```

## Tests

None of its own: it joins `motion.ts` and `view.ts`, which have tests, with the
browser's pictures.
