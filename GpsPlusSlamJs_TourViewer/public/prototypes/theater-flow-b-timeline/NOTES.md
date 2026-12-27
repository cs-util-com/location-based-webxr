# Theater flow B: a timeline strip

A strip at the bottom edge is the scene: time runs along it, each character has a lane, each take is a block. A take starts at the play head, and the other lanes play along.

- **One dock above the strip** holds the state's one filled button and at most a few quiet ones. During a take both are gone: the strip becomes thin lines at the edge, and a red frame, the character's name and the time say that it records.
- **The strip has two sizes.** Closed it is 44 to 64 px high and is dragged to move the play head. Opened (tap it, or its arrow) its lanes are 44 px high: a name picks who is played, a block picks a take to retake or delete.
- **Where each action lives:** play and pause on the strip's left; choosing and adding a character on the lane's name; retake and delete of a kept take on its block; undo, redo and export in the dock of the opened strip. "Next character" only opens the strip.

## How a take ends

By **holding** a thumb anywhere in the lower 38 % of the screen for 0.6 s, or by the longest take (60 s, counted down over the last 5 s).

- **Why a hold:** the thumb rests near the glass while the phone is waved about, most of all when a small figure is acted by moving the phone. A tap would end takes by accident; here a short touch only says "Keep holding to end".
- **Why a large zone:** it is found without looking.
- The take ends where the thumb came down, so the hold itself is not in it.
- A finger that slides more than 40 px looks around and ends nothing. A slower drag still counts as a hold: below about 65 px a second at 0.6 s.
- The timeout only guards against a forgotten recording; its take goes to review like any other.
- During the countdown a tap in the same zone cancels, since nothing can be lost yet.

The three times are in the closed "Settings" drawer. They were chosen by reasoning and not tried on a phone. The verdict on the hold would flip:

- **Hold, 0.2 to 1.5 s:** at about 0.3 s or less it is a tap again and loses its reason; above about 1 s it feels like a stop that does not work, and a plain tap would be better.
- **Countdown, 0 to 10 s:** 3 s is enough to raise the phone, not to walk to a far mark; whoever has to walk needs 5 s or more.
- **Longest take, 10 to 180 s:** below about 30 s it cuts real speeches, and the timeout becomes the usual end instead of the exception.

## States and transitions

Names marked * are this variant's own; the others are the common ones.

- `placing` --place--> `choosing`
- `choosing` --choose--> `ready`; --back--> `placing` (only without takes) or `ready`; --select*--> `takes`; --undo, redo*--> `takes`
- `ready` --record--> `countdown`; --open*--> `takes`; --undo--> `reviewing` (brings a dropped take back)
- `retake` - as `ready`, but for a take that is made again; the old one stays until the new one is kept
- `countdown` --countdown end--> `recording`; --back, interrupt--> `ready` or `retake`
- `recording` --stop, timeout--> `reviewing`; --interrupt--> `recovering` (the page was left)
- `recovering` --recover--> `reviewing`; --discard--> `retake`; --undo--> `reviewing` (another dropped take)
- `reviewing` --keep--> `saving`; --retake--> `retake`; --undo--> `reviewing` (another dropped take)
- `saving` --done--> `kept`; --failed--> `reviewing`, with the reason
- `kept` --next*--> `choosing`; --open*--> `takes`
- `takes` --choose--> `ready`; --select*, delete, undo, redo*--> `takes`; --retake--> `retake`; --back--> `ready` or `retake`; --export--> `exporting`
- `exporting` --done--> `exported`; --failed--> `takes`, with the reason
- `exported` --back--> `takes`
- `play` is logged without a change of state.

## Rules of the strip

- One character is in one place at a time. A new take replaces that character's takes it overlaps, says so before it is kept, and undo brings them back. Choosing a character moves the play head past a take they already have there.
- After a take is kept the play head returns to its start, so that the next character can answer it.
- A dragged play head snaps to the start and to the ends of takes.
- A take dropped by "Retake" or "Discard" can be brought back until the next take is kept, also while a new or a cut-off take waits for its decision. The two then change places, so neither is lost.
- The second tap of a double tap is ignored for 0.35 s after each change of state. A hold may begin at once: it needs the whole hold time, so a tap ends no take.

## What it does well

- What plays along, from when, and who has no take yet is seen without a list.
- An answer in the middle of a scene needs no new idea: drag the head there and record.
- Delete and undo show their effect on the block itself.

## Where it breaks

- **Many characters:** opened, each lane costs 44 px. Three leave the room visible; about six would cover half of a small phone, and more need scrolling.
- **Long scenes:** the strip always shows the whole scene, with no zoom. On a 360 px phone the lanes are about 160 px wide when open, so in a two-minute scene a 3 s take is a sliver and neighbours compete for the thumb.
- **Held sideways** the opened strip and the dock take about half of the height, and the ring sits in the middle and not at the thumb. The zone reaches both edges, so the hold works there, but nothing shows it.
- It keeps one take per character and moment. Two tries cannot be compared.
- "Adding" a character is picking one of the three in the shared cast; making a new one is not shown.
- Nothing is stored. Leaving the page while recording is handled as long as the tab lives; a closed tab is only simulated by `?interrupt=1`.

**Steps it handles worst:** export, two taps away from a kept take and easy to miss; and choosing the first character, where an empty timeline is shown before there is any time to speak of.

## Stand-ins

- Choosing a character walks the phone to a mark by the stage, so that takes do not pile up on one spot. In AR the person walks. The squirrel's mark is the low wall, with the phone lowered; it is raised again when its take is kept or another character is chosen.
- The marks suit a stage in the middle of the room; near a wall they shift.

## What the screenshots showed

Headless Chromium with a software renderer, at 360x670, 412x915 and 800x360: the whole flow with three characters, and `?interrupt=1`. No errors in the console. Not tried on a phone, with tilt or by a person.

- **Placing, choosing:** ring and button are clear of each other. All three empty lanes fit on each size.
- **Countdown, recording:** only the number, or the frame, the name with the time, the ring and the thin lines. The ring fills while held. A short tap did not end the take. Over the king's pale collar the ring is weak; the frame still says that it records.
- **Playing along:** the king passes close by the jester and is out of view for part of his circle, so that then only his line at the edge tells that he plays.
- **Reviewing:** the new take is a dashed block. The buttons cover no face upright. In the cut-off scene the king passes beside the jester or behind it, partly outside the picture. The view avoids only figures on stage when it is chosen, so a take that starts later can still walk in front.
- **800x360:** words move beside the buttons. Heads and crowns are in the picture; the dock and the strip cover the lower part of a reviewed figure, most of all the squirrel's.
- **Takes, picked, deleted:** the picked block has a white outline, the deleted king's lane shows a plus again, "Undo delete King" stands beside the export. At 360 px it wraps below it.
- **Export, saved:** the file name fits on one line on each size.
- **Interrupted:** with `?interrupt=1` both figures stand on the stage behind the reason. After a page that was left, the phone looks at the cut-off figure from its front. Watch, retake, bring back and keep worked on each size.
- **At 360x670 only:** with `?fail=save` and `?fail=export` the reason is red above the same button, and the second try worked. Those two were taken before the marks and the step back to the stage were moved; the dock was the same.
- **Without pictures, at 360x670:** moving the stage, cancelling the countdown, leaving the page while recording, the timeout at 10 s, a retake from a block, undo and redo.
