# figure-lead.ts

## Purpose

Leads the small figure of a take like a puppet, frame by frame, while its lines are spoken. It joins the walk (`puppet-walk.ts`) with what is known of the room (`room-around.ts`).

## Public API

- `createFigureLead({ mesh, surfaceY }) -> FigureLead` - both are asked in every step: the mesh from the stage with the second it was built, and the height of the surface below `overHand`. `null` where there is none.
  - `anew()` - a count begins, and so does the way.
  - `step(timeMs, phone | null) -> LedFrame | null` - every frame. `null` only before the first place of the phone; a phone that is lost later keeps the hand where it was. Throws only when the room does.
  - `facts()` - for the log, as of the last step: what it stands on, how old the mesh is, when a surface was known first and from what.
- `handOf(phone, aheadM) -> Hand` - in the middle of what the phone sees. The puppet page uses it too.
- `overHand(phone)` - from where to look down for the surface below that hand.

## Invariants & assumptions

- **It waits for nothing.** With nothing known the figure stands on the floor of the stage. What is known later lets it fall or step, as the walk does: it never is elsewhere in the next frame.
- The surface is looked for from the height of the phone. A hand that ducks the figure is below the seat, and from there the chair would not be seen.
- All is in the coordinates of the stage, so a phone that finds its place anew, and says how, moves nothing here: only what the room gives is missing until it is seen anew.
- The start values are those of `lead-settings.ts`.

## Example

```ts
const lead = createFigureLead({ mesh: () => stage.room(), surfaceY });
lead.anew();
const frame = lead.step(timeMs, pose);
```

## Tests

- `figure-lead.test.ts` - the hand; a leap onto a chair with a mesh, a hit test, both or a mesh that comes at any quarter of a second, and no frame in which the figure jumps from place to place; a new count.
- `theater-director-lead.test.ts`, `playwright-tests/theater-lead.spec.js` - the whole way.
