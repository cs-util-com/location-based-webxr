# `test-utils/measuring-phone.ts`

Test-only. A made-up phone 5 m in front of known marks, with a clock of its own.

- `createMeasuringPhone(onXrFrame)`: `onXrFrame` gets every frame (`wireMeasuring(...).onXrFrame`, or `runXrFrameUpdates` in a whole-app test).
  - `aim(mark, turnDeg)`, `shoot(mark, turnDeg)`, `measure(mark)` (three shots, one finished point), `frame(pose)` (null: no view).
  - `press(selector)`, `pressCard(label)`, `text(name)` for the controls of `measuring/measuring-hud.ts`.
  - `now()`, `wait(ms)`: its clock.

Used by `measuring/wire-measuring.test.ts` and `main.measuring-wiring.test.ts`.
