# `camera-to-ar-flow.ts`

## Purpose

The order of the calls from an ordinary camera picture to an AR session and
back, with the times of each step.

## Public API

- `createCheckFlow({ store, camera, requestSession, scene, now })` returns
  - `openCamera()`: opens the camera; a failure goes into the list, a
    `NotAllowedError` as refused. Never rejects.
  - `start()`: one try; does nothing unless a live camera is on screen. Never
    rejects.
  - `end()`: ends AR. `answer(black)`: stores the person's answer.
- `errorName(error)`: "Name: message".
- `ArSession`, `CheckCamera`, `ArScene`, `CheckDeps`: the browser's parts.

## Invariants

- No `await` stands between the tap and `requestSession`: the browser allows
  AR only while the tap counts.
- `stop-first`: freeze, stop, request. `stop-after`: freeze, request, and stop
  when the session is there. The session's time is read before that stop.
- Every end of a session (End, the back gesture, a failed scene) leads back to
  the camera once. When `end()` rejects, the page resets itself, because the
  session's end event may never come.
- The camera is opened again only when it is not live any more.

## Tests

`camera-to-ar-flow.test.ts`: both orders up to the first promise, the times,
three openings over two tries, a refused and a failed camera, a refused
session in both ways, a scene that fails to start.
