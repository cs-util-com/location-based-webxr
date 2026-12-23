# `renderer.ts`

**Purpose:** draws the square and what a phone shows of it, with plain WebGL2.

## Public API

- `createRenderer(canvas): Promise<Render | null>`: `null` where there is no
  WebGL2; rejects with the compiler's message when a shader does not compile.
- `Render(size, picture)`: draws one picture. `size` is in CSS pixels with the
  device ratio to draw at.
- A picture holds the view, the phone's outline, the smear, the jump, the sculpture
  and the marks.

## Invariants & assumptions

- It keeps no state of the scene: the same `Picture` gives the same pixels.
- The shadow of the square is drawn once, that of the virtual things only when
  they have moved.
- Shaders compile beside the page's own work where the browser can do that.
- The picture is drawn with four samples per pixel and copied; where the browser
  offers fewer, with fewer.

## Example

```ts
const render = await createRenderer(canvas);
render?.({ w: 390, h: 456, ratio: 2 }, picture);
```

## Tests

None: drawing code, checked by looking at the page. The geometry it draws from
is tested in `view.test.ts`.
