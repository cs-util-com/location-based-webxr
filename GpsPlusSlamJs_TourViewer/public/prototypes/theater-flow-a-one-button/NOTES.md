# Theater flow A: one button

One large button stands at the thumb and always means the next step: place, record, keep, next character. At most one small control stands on each side of it; everything else is a sheet one tap away. During a take the screen shows a recording mark, the character's name and the time.

`scene.js` holds the transitions as a table and the rules of the takes, `main.js` the page; each has its tests in a `*.test.js` beside it.

## How a take ends

- **It starts** with a tap on the button and a countdown of 3 s, which the same button cancels.
- **It ends with a hold:** press for 0.5 s anywhere in the lower 45% of the screen, or in the right 45% when the phone is held sideways.
  - Why not a tap: a thumb that shifts its grip while acting would end the take.
  - Why not a hold released (record while pressed): the thumb would be tied up for the whole take, and one slip would end it.
  - The area is drawn with a dashed line during the countdown and is invisible in the take. A ring fills under the thumb while it holds.
  - The take is cut where the press began, so the wait is not in it.
  - On a keyboard, Space, or Enter on the focused stop area, is held as long.
  - A finger that slides more than 40 px looks around and ends nothing. A slower drag still counts as a hold: below about 80 px a second at 0.5 s.
- **A timeout** at 60 s ends a forgotten take; it is reviewed like any other. The last 10 s show the end time.
- **A page put in the background** ends the take too and leads to `recovering`. In a countdown it goes back to `ready`.

## Timings, in the closed Settings drawer

None of these was tried by a person acting; the values are starting points.

- **Countdown, 3 s (0 to 10):** too short once the actor has to walk to a mark; about 5 s then.
- **Hold to stop, 0.5 s (0 to 1.5):** 0 makes it a tap. If brushes never happen on a real phone, 0 is simpler and the verdict against the tap flips. From about 1 s a hold may feel as if nothing happens.
- **Longest take, 60 s (5 to 180):** wrong for a monologue. Below about 20 s it would cut takes the person means to go on.

## States and transitions

- `placing`: place -> `choosing`
- `choosing`: choose, add or back -> `ready`
- `ready`: record -> `countdown`; characters -> `choosing`; takes -> `takes`; undo -> `reviewing` or `recovering`, where the take was dropped
- `countdown`: countdown end -> `recording`; back or interrupt -> `ready`
- `recording`: stop or timeout -> `reviewing`; interrupt -> `recovering`
- `reviewing`: keep -> `saving`; retake -> `retake`; undo -> `reviewing` or `recovering`, with another dropped take
- `saving`: done -> `kept`; failed -> `reviewing`
- `kept`: characters -> `choosing`; takes -> `takes`
- `retake`: as `ready`, with undo -> `reviewing`
- `takes`: use, delete or undo -> `takes`; play -> `playing`; export -> `exporting`; back -> `ready`
- `playing`: stop or done -> `takes`
- `exporting`: done -> `exported`; failed -> `takes`
- `exported`: done -> `ready`
- `recovering`: recover -> `reviewing`; discard -> `ready`; undo as in `reviewing`

Added to the common names: the state `playing`, and the events `add`, `characters`, `takes` and `use`.

## Rules of the takes

- Every take starts at the scene's beginning. One take per character is in the scene: the newest kept, or the one picked in the sheet.
- The character being acted never plays along with itself.
- Retake and discard can be undone until the next take is kept, also from the review of a new take or of one that was cut off. The two takes then change places, so neither is lost.
- Every delete can be undone, the last one first.
- A retake begins where the dropped take was acted, not where it was looked at.

## What it does well

- The next step is always in the same place, so it can be found without looking.
- Nothing covers the room in a take, and no single tap loses one.
- Recording, keeping and recovering need no sheet.

## Where it breaks

- **The end of a take has to be learnt.** Someone who misses the sentence in the countdown sees no control in the take. This is the biggest risk.
- **Timing between characters is the weakest step of the flow.** There is no way to start the jester's take at second 5; the person has to wait silently.
- **Reviewing is next.** It goes round from the start, without a way to jump, and another figure stands in front of the one reviewed when no side of it is free.
- The takes sheet covers half of a small phone and grows long with many takes; it scrolls.
- The stage cannot be moved once placed.
- In this prototype a real closed tab loses its takes, because nothing is stored; only `?interrupt=1` and a page in the background show the recovery.

## Seen in screenshots

The whole flow with `?fail=save`, and `?interrupt=1&fail=export`, at each size in headless Chromium. No real phone and no tilt.

- **360x670:** all controls inside the screen. The countdown's number is clear of the dashed stop area. In a take only the mark, the name and the time are left. The sentence above the button touches the feet of a figure in review. "Squirrel" was cut off in the left control; it was narrowed, and the name then measured as fitting.
- **412x915:** the same with more room; figures in review stand free above the sentence. The takes sheet with four takes fills about 40% of the height.
- **800x360:** the button is at the right thumb and sheets open beside it. The takes sheet scrolls from the third character on. The open settings cover the button. The form for a new character needed scrolling; it was made lower and then measured as fitting.
- **Squirrel:** the view drops to the floor when it is chosen, so the other figures tower over it, and its review looks at it from its own height. After keeping, the view stands again. Held sideways it stays in the picture with its whole hop; upright the sentence covers its lower half when it hops near.
- **Failures:** a red sentence with the reason, and the button is back to Keep, or the sheet with Export is back.
- **Recovery:** the cut-off jester stands still with "6 s are safe". While it plays, the king passes beside the jester or behind it. When the cut-off take was a retake, the sentence also offers the take before it.
- **Playing along:** when an earlier take ends before the new one, its figure stays in its last pose with its mouth closed.
