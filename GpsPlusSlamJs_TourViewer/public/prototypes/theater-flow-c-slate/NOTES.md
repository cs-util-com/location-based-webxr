# Theater flow C: a slate with sections

The play has three short scenes. Between takes a clapperboard stands in the lower part of the screen and names the scene, the role and the take. Each of these three fields opens the one place where it is changed. During a take the slate is gone.

`slate.js` is the flow (tested in `slate.test.js`), `board.js` the takes per scene and role (tested in `board.test.js`), `slate.css` the look.

## How a take ends

- **A short hold (0.6 s) on the thumb's zone,** the lower 30 % of the screen, or its right side when the phone is held sideways. A ring fills meanwhile, and the phone buzzes when the take is cut.
  - Why not a tap: the thumb rests near the glass while the person walks and turns, and one touch would end the take.
  - Why not "hold while recording": a thumb pressed down for a whole scene tires the hand and hinders turning the phone.
  - On a keyboard, Space, or Enter on the focused zone, is held as long.
  - A finger that slides more than 40 px looks around and cuts nothing. A slower drag still counts as a hold: below about 65 px a second at 0.6 s.
- **A timeout (45 s) as the second end.** A scene is short, so a longer take was most likely forgotten. The last 5 s are counted down at the top. The take goes to review as after a hold, so nothing is lost.
- **An interruption:** when the page is hidden during a take, the take ends there and waits for a decision. During the countdown it only goes back to the slate.

## Timings, in the closed settings drawer

All three are tried at one value only and with a mouse, so the choice is provisional.

- **Countdown, 3 s (1 to 10):** enough to raise the phone. If people must walk to their spot after the tap, about 5 to 8 s is better, and a slate in the lower half is then in the way for longer.
- **Hold to cut, 0.6 s (0.2 to 1.5):** below about 0.3 s it is as easy to set off as a tap and loses its reason. Above about 1 s the wait lands in the take's end, and a plain tap with an undo would be the better choice.
- **Longest take, 45 s (10 to 90):** if one scene often needs more than about 60 s, a timeout cuts real acting, and the idea of short sections does not fit the play.

## States and transitions

Names marked * are this variant's own; the others are the common ones.

- `placing`
  - `place` to `choosing`, or to `ready` when a role is set already
- `choosing`
  - `choose` to `ready`
  - `back` to `ready`
  - `move stage`* to `placing`, while the play has no takes
- `ready`
  - `record` to `countdown`
  - `open play`* to `sections`
  - `open roles`* to `choosing`
  - `open takes`* to `takes`
  - `move stage`* to `placing`, while the play has no takes
- `countdown`
  - `countdown end` to `recording`
  - `back` or `interrupt` to `ready`
- `recording`
  - `stop` or `timeout` to `reviewing`
  - `interrupt` to `recovering`
- `reviewing`
  - `keep` to `saving`
  - `retake` to `retake`
- `recovering`
  - `recover` to `saving`
  - `discard` to `retake`
- `saving`
  - `done` to `kept`
  - `failed` to `reviewing` or `recovering`, where it came from, with the reason
- `kept`
  - `another take`* to `ready`
  - `open roles`*, `open play`*, `open takes`* as in `ready`
- `retake`: the slate of `ready` with the next number; it leaves as `ready` does, without `move stage`
- `takes`
  - `play` (another number), `use take`*, `delete`, `undo` stay in `takes`
  - `back` to `ready`
- `sections`*: the whole play, scene by scene
  - `choose section`* to `ready`
  - `play` to `playing`
  - `export` to `exporting`
  - `back` to `ready`
- `playing`*: the scenes one after the other
  - `done` or `back` to `sections`
- `exporting`
  - `done` to `exported`
  - `failed` to `sections`, with the reason
- `exported`
  - `back` to `ready`

## Rules the flow keeps

- Nothing is erased. A retake, a discarded cut-off take and a deleted one stay on the slate as a struck number, and "Bring take 2 back" undoes it at any time until the page closes. Numbers are never given twice.
- A kept take is circled, which means it is in the play. Another one is circled with "Use take 1".
- Only circled takes play along and are exported.
- The second tap of a double tap is ignored for 0.35 s after each change of state.
- The squirrel lowers the phone from its slate until the end of its take; it stands up again for every other state that does not watch a figure.

## What it does well

- Scene, role and take number are said in one look before every take, and again when judging it.
- Short scenes keep a mistake cheap: only that scene is played again.
- The partner stands at the start of their take while the slate is up, so the person knows where to look before it begins. A ring marks where the last take of the same role began.
- Recording cannot be mistaken: a red frame, the role and the time, and no slate.

## Where it breaks

- A person who wants one long scene gets nothing from the sections and still sees them.
- Three scenes are fixed; there is no way to add, name or reorder one.
- Characters do not carry on from one scene to the next: where the king ended scene 1 is not shown in scene 2.
- The slate covers the lower 30 % of a small phone in portrait, and on 800x360 the right part of the stage. A figure that walks there is partly hidden in review.
- With more than about six takes of one role, the numbers scroll sideways.
- The takes live in the page only. The recovery after a closed tab is shown with `?interrupt=1`; the page does not store a real one.
- Bringing back a take that was never saved is instant here. A real page would have to save it then, or store dropped takes too.

**The steps it handles worst:** choosing among takes, because only one is seen at a time and a comparison is from memory; and adding a character, which is a fixed cast of three here.

## What the screenshots showed

The whole flow with `?fail=save`, and `?interrupt=1&fail=export`, at each size. No page errors.

- **360x670**
  - Placing, the cast and the slate leave the upper two thirds to the room. The open stick reaches a little into the stage ring.
  - Recording shows the frame, "King 0:04" and the cut ring only; with a partner also "with King", and the king is seen in full.
  - In review the king's feet end just above the slate. With the failure text the slate is taller and touches his hem.
  - The scene list is the tallest card, about half of the screen.
  - After the recovered take is kept, the phone stays where the review left it, and the king, back at his start, is outside the picture.
- **412x915**
  - The same, with more air: figures and their shadows stand clear of the slate while a take is watched.
- **800x360**
  - The slate stands at the right. The king, seen from the front, is clear of it, but as his walk leads to the right the slate covers his lower half.
  - A watched figure is in the picture from the crown to the feet.
  - The scene list with the failure text did not fit by 11 px. Its rows are lower now, and it fits.
  - The settings panel scrolled and left a dark strip above it. Its sliders take one line each now, and it fits.
- **Watching the whole play** keeps the furniture out of the way, but not the figures: they can cover each other, and one that walks far can leave the picture at the side for a moment.
