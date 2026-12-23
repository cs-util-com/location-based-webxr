# `backdrop.ts`

**Purpose:** the park as a ready picture behind the scene.

## Public API

- `paint(story)`: lays the park on the stage. `forget()` after a change of size.
- `boundsOf(thing)`, `again(thing)`: paints a tree or a lamp once more, over
  what stands behind it.
- `melt()`: fades the picture into the page where the text runs.

## Invariants & assumptions

- **The park itself is painted once when a scene has arrived, not in each
  frame:** a coarse picture serves while the camera moves, a crisp one as soon
  as it rests. This is what keeps the page smooth.
- When the camera is almost there, `paint` puts it exactly on its goal.

## Example

```ts
backdrop.paint(story);
```

## Tests

None: drawing code, checked by eye.
