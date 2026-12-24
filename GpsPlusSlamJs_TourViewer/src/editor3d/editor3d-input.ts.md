# editor3d-input.ts

## Purpose

The 3D view's pointer, touch and keys for editing (the design's): select
first, then drag a handle of the gizmo; a click selects what is under the
pointer (nothing: none); a double click or a double tap frames it (on
nothing, both zoom toward the point where the scene has `zoomTowards`); the
keys nudge, turn, lift, delete and duplicate the selection; two fingers
move the camera only, and a second finger during a drag cancels it.

## Public API

- `createSceneInput({ element, surface, scene, page, clickPx? })` -> the input
  (`clickPx`: a mouse press that moved less than this is a click, this far or more a drag; the
  globe passes its routing table's `dragPx`, 5, in place of `INPUT`'s 4),
  listening until `dispose`:
  - `element` - the view's box (its presses are read in the capture phase,
    before the globe's camera controls on the canvas see them);
  - `surface` - the canvas: only a press on it is the scene's (the docks
    over the view keep theirs), and pointer positions are read against it;
  - `scene: InputScene` - `target(selection)`, `handleAt(pointer)`,
    `objectAt(pointer)`, `pickAt(pointer)`, `world`, `space` (the
    `PoseSpace` of the targets' poses), `preview(target, preview | null)`,
    `hover(handle)`, `lockCamera(on)`, `frame(selection)` (two
    fingers are the camera controls' own; see below);
  - `page: InputPage` - `gestureStarted(id, handle)`, `gestureEnded()`,
    `selected()`, `select(id)`, `mayEdit()` (asked before a drag of a handle
    or a hold of the keys starts; false: nothing starts, and the camera does
    not take the press either), `commit(edit)` (a `GestureEdit`; false: the
    page refused it),
    `remove(selection)`, `duplicate(selection)`,
    `editedWhole(selection)` (removed and duplicated though it has no
    target), `say(text)`, `sayLocked()` (a pose key was refused),
    `groundMenu(point, at: WorldPoint | null, station | null)`,
    `objectMenu(point, id)`, `keysFree(event)`.
  - Returns `frame()` (each frame: a drag waiting for its ground tries
    again; a gesture whose selection changed meanwhile is cancelled),
    `cancel()` (a gesture under way ends unwritten: an undo or a redo),
    `gesture()` (its handle, `"key"`, or null), `dispose()`.
- `INPUT` - a click moved less than 4 px (a tap 8 px); a double tap within
  400 ms and 30 px.
  - A `dblclick` after a touch press is ignored: a browser adds one to a
    double tap, which the input already answered, so it would frame (or
    zoom) twice.
  - One rule: a press that moved the click distance or more is a drag.
    The globe's routing table draws its line there, and the input follows
    the same `>=`, so a mouse press that moved exactly 4 px (a finger
    8 px) is a drag (`editor3d-input.test.ts`, "the input's click
    distance").
- `TWO_FINGER_CANCEL` - the toast a second finger's cancel says.
- Types `InputScene`, `InputPage` (the input itself is `ReturnType<typeof createSceneInput>`).
- `InputScene.clickWaited?()` and `answerClick?(pointer)` - while a click
  is waited for, a press starts no gesture (and no handle is hovered), a
  click (a press that did not move) is the scene's answer and selects
  nothing, a double click frames nothing; a drag stays the camera's.
- `InputScene.stepCamera?(code)` and `zoomTowards?(pointer)` - the globe's
  routes (`globe-gestures.ts`): an arrow with nothing selected is
  `camera-step` (it still stays off the page without the hook), a double
  click on nothing is `camera-zoom` (without the hook it does nothing).

## Invariants & assumptions

- **It knows no latitude and longitude,** no store and no tour, and
  imports nothing that does (held by `drag-maths-plain-pose.test.ts`). The
  tour's page is wrapped by `inputPageOf` (`tour-gesture.ts`), which gives
  a gesture's start and end to the store, words the refusal and turns the
  ground menu's point into a ground place.
- **A click on a group's member picks it alone.** A press on a grip of a
  group (a folder: its members' bodies are grips) starts the group's drag
  at once; when it is released before it went the click distance (a
  finger's tap distance) and the press lay on one of the group's
  `members`, the drag writes nothing and that member is selected. A press
  that went the distance writes the group's one edit and selects nothing;
  a click of the disc over no member (or over another object) keeps the
  group selected.

- **The object and ground menus:** a `contextmenu` on the canvas never
  opens the browser's menu. Over an object the layer picks
  (`objectAt`: the layer alone, not a station's found circle) it opens
  the page's object menu (`objectMenu`) for that object; elsewhere the
  page's ground menu (`groundMenu`) with the station whose found circle
  holds the point (`pickAt`; null: none, for its Paste here) and the
  sampled ground's point under the pointer (null where none has
  loaded) - unless the press moved (a right drag pans: the
  browser sends its `contextmenu` after the release, so the last ended
  press is kept until the next) or was part of two fingers. A
  `contextmenu` sent while a mouse button is still down (some systems do)
  waits for the release and opens only if the press did not move; a
  finger's long press opens it at once, and its release then selects
  nothing. Nothing during a gizmo drag; a dock's press is the dock's.
  iOS sends no `contextmenu` for a long press, so the page times one
  itself (`../editor/long-press.ts`, `LONG_PRESS`: one finger held within 8 px for
  500 ms): it opens the menu at the point the finger went down, unless the
  press moved, became part of two fingers or started a gizmo drag.
  Whichever of the two comes first (the page's timer or a browser's own
  `contextmenu`) marks the press moved, so the menu opens once and the
  release selects nothing.

- **What it writes, and nothing else:** `gestureStarted` at a drag's press
  or a key hold's first press, `gestureEnded` when it ends, and the one
  edit of a finished gesture through `page.commit` (one undo step). On a
  release the store is told first, then the edit is written, then the
  preview is dropped, so no frame shows the old pose.
- A held key is one gesture: its repeats move the preview; letting go of
  every held key (or the window losing focus) writes one edit. A press
  and release is one step. (The design merged quick repeats of a key
  into one undo step; here a hold is the unit.)
- The camera's controls are locked (`lockCamera`) during a drag (and,
  after a second finger cancelled one, until the last finger is up)
  rather than kept from the events, so their own bookkeeping of the
  pointers stays whole. A press on a
  handle locks them BEFORE the gesture reads the pointer: the lock (the
  globe's controls' `lease(true)`) stops the orbit's coast, so the camera
  stands still from the press on (a press that finds nothing to grab
  unlocks again). It stops no flight, and needs not: a press on the
  canvas ends the opening approach in the same event (`approach.takeOver`,
  `editor3d-globe.ts`), so no flight outlives the press.
- Two fingers are the camera controls' own (the globe view's, which
  pinch, twist and tilt as in the globe lab): a second finger cancels a
  drag and blocks new presses until every finger is up, and the fingers
  are not read here. The camera is
  unlocked at once (before the controls read that finger: the listener
  captures) when the controls saw the first finger; when the second
  finger cancelled a drag, the first was held from them, so the camera
  stays locked until every finger is up (given the second alone they
  panned, then dropped it when the first lifted). Tested as a row of the
  globe's routing table (`globe-gestures.ts`, `fingers`) and as that
  sequence against a stand-in for the controls.
- A drag waiting for its ground shows a `progress` cursor until the
  ground arrives (then `grabbing` again).
- The handle under the mouse is looked for only when the pointer is over
  the scene itself (the canvas), never over a dock.
- When the selection changes during a gesture (Esc, a click elsewhere,
  the tree), a drag is cancelled, but a key hold is written: its nudges
  were already shown. A key arriving for another selection before the
  next frame writes the old hold first.
- Keys are ignored during a drag, and wherever `keysFree` says no (a
  field, a menu, the pattern's keys on a menu's button, a dialog). T, F, Home, Esc, Ctrl+Z and Ctrl+Y are left to the
  shell and the page; the arrows are taken even with nothing selected (Q,
  E, PageUp and PageDown then are not).
- A code has no target: no handles, no Del, no Ctrl+D (read-only in the
  3D view, as on the map).
- A selection the page edits as a whole (`editedWhole`: a plain folder)
  needs no target in the scene: Del and Ctrl+D on it go to the page's `remove` and `duplicate` (the page
  deletes or copies it whole), with the browser's own keys kept off.
- A locked station (`poseLocked`) takes no nudge, turn or lift key: the press is refused and said once (`sayLocked`; a held key's repeats say nothing more). Delete and copy keys still work on it.

## Examples

```ts
const input = createSceneInput({ element: box, surface: canvas, scene, page });
// each frame:
input.frame();
```

## Tests

`editor3d-input.test.ts` (jsdom): a drag dispatches its start and end and
writes one edit, nothing during twenty frames, in that order; a second
finger cancels it, writes nothing, says so, then tilts the camera and
keeps it locked until the last finger lifts; a selection change cancels a
drag; a press off the gizmo, or on a code, starts nothing; a click selects
what is under it or nothing, a moved press selects nothing; a double tap
and a double click frame, and on nothing zoom toward the point; a double
tap answers once though the browser adds a dblclick; every key of the design, a held key as one
gesture, Del, Backspace and Ctrl+D (said on a folder), the keys left to others, fields and
dialogs, codes, and keys during a drag; with nothing selected only the
arrows are taken from the page. A cancel (an undo) and a pointercancel
write nothing; the right button and a press during a key hold start no
drag; a window blur, a selection change and a key for another selection
write a held key's edit; the camera is locked before the ground is read;
the hover asks only over the scene; a progress cursor while a drag waits.
Its implementation was written before these tests; each of these mutants
turns it red: a dispatch per move, a commit on the second finger, a commit
per key press, no click threshold, a cancel or a pointercancel that
commits, no right-button or key-hold guard, a blur or a selection change
that discards a hold.

`editor3d-input.test.ts` also covers a finger held still opening the
ground menu with no `contextmenu` from the browser, once even when the
browser sends one too, its release selecting nothing; and an orbit or a
pinch opening nothing. `long-press.ts`'s own sweep is in
`../editor/long-press.test.ts`.

`editor3d-input.test.ts` also covers the keys on a locked station: nothing committed, said once a press, delete still works.

`editor3d-input.test.ts` also covers the object menu: a right click, a
`contextmenu` sent while the button is down, and a finger held still, over
an object the layer picks, each opening the object menu for it and not the
ground menu; and the ground menu naming the station whose found circle
holds the point.
