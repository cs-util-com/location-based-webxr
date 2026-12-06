# `recording/perf-sample-window.ts`

## Purpose

The Recorder's perf samples. While a recording runs, every 10 s it writes
one `diagnostics/note` of kind `perf-sample` into the recording, plus one
final note for the partial window at Stop. A reader of the zip sees how the
frame rate, the render cost, the heap and the scene grew over the session,
lined up with every other recorded event.

The window is pure apart from its timer: the numbers come in through
`frame`, `qrCapture`, `depthSample`, `revisitSwitch`, `gpsFix` and `qualityVerdict`, and through the
optional end-of-window reads in `sources`. `perf-sample-sources.ts` is the part that
reads the frame loop, `renderer.info` and the visualizers.

## Public API

- `PERF_SAMPLE_KIND`: `'perf-sample'`.
- `PERF_SAMPLE_WINDOW_MS`: `10_000`.
- `round1(value)`: rounds to 0.1, the notes' ms precision (the revisit
  notes use it too).
- `createPerfSampleWindow({ dispatchNote, nowEpochMs, sources? })` returns a
  `PerfSampleWindow`:
  - `frame(intervalMs, render)`: one rendered frame. A non-finite or
    non-positive interval is ignored (the first XR frame has `dt` 0). A
    non-null `render` replaces the last one seen in the window.
  - `qrCapture(ms)`: one QR camera capture and its cost.
  - `depthSample()`: one recorded depth sample (`main.ts` calls it for
    each one instead of logging a line per sample).
  - `revisitSwitch(applyMs)`: one revisit switch the page dispatched and
    its apply time (a non-finite or negative time is ignored).
  - `gpsFix(fixTimeMs, arrivalMs)`: one GPS fix, its own `timestamp` and
    the capture clock when it arrived (both epoch ms); the window keeps the
    largest absolute gap.
  - `qualityVerdict({ accept, reason? })`: one image-quality verdict.
  - `finish()`: writes the final note (`final: true`) and stops the timer.
    Idempotent; every call after it is ignored.
- `sources`: `readHeap`, `readSceneCounts`, `readClockSkewMs` and
  `readBattery`, each optional, read at the end of each window.
- Types: `PerfRenderStats`, `PerfHeapStats`, `PerfBatteryStats`, `PerfSampleSources`,
  `PerfSampleWindowDeps`, `PerfSampleWindow`.

## The note's detail

Flat, as `diagnostics/note` requires (numbers, strings, booleans, null):

- the scene counts from `sources.readSceneCounts`, by name;
- `windowMs`, `final`;
- `frames`, `p50Ms`, `p95Ms`, `maxMs`, `refreshIntervalMs` (each rounded to
  0.1), `over33Ms`, `over50Ms`, `over100Ms`, `droppedFrames`, from the
  framework's `createFrameHistogram` (`utils/frame-histogram`), one per
  window;
- `drawCalls`, `triangles`, `programs`: the last frame's main render
  (`programs` null when the renderer does not list them);
- `heapUsedMb`, `heapLimitMb`, rounded to 0.1. Coarse: Chrome quantizes
  `performance.memory` and updates it only now and then unless the page
  has precise memory info, so the same value over many windows means "no
  update seen", not a flat heap;
- `qrCaptures`, `qrCaptureMs`;
- `depthSamples`: the depth samples recorded in the window (several per
  second on a phone);
- `revisitSwitches`, `revisitApplyMsMax`: the revisit switches dispatched
  in the window and the longest apply time (null without one);
- `fixClockGapMaxMs`: the largest gap between a GPS fix's own time and the
  capture clock at its arrival (null without a fix);
- `clockSkewMs`: `Date.now()` minus the capture clock at the window's end;
- `batteryLevel` (0 to 1), `charging`: null where the browser does not
  answer;
- `qualityChecked`, `qualityRejected` and one `rejected:<reason>` per
  reason seen in the window;
- `qualityFailOpen` and one `failOpen:<reason>` per reason: accepted
  verdicts that never judged the frame (`fail-open`, `decode-failed`,
  `analyze-error`). They are not in `qualityChecked`, so that counts only
  frames actually judged.

## Invariants and defensive measures

- **One note per elapsed window, plus the final one**, each counting only
  its own window: every counter and the histogram are reset after each note.
- **A missing measurement is null, never zero.** With no AR session (the
  no-AR mode) a window has `frames: 0`, null percentiles and null render
  fields. A browser without `performance.memory` gives null heap fields.
- **`droppedFrames` rests on the previous window's p50** as the refresh
  interval, so the first window's is null. It is the measure to read on a
  30 Hz device: there the frame interval is about 32 to 33 ms, so a large
  share of ordinary frames (around 40%) land over 33 ms and `over33Ms`
  counts them by design. A display that changes its rate
  mid-window is estimated against the old rate for that window.
- **A rejection reason becomes a key only when it is a short slug**
  (`/^[a-z0-9-]{1,32}$/`), else it counts as `rejected:other`, so a free-text
  reason can never grow the note.
- **A failing source or dispatch never stops the recording**: each is
  caught and logged, the source reads as null.
- **`atMs` is epoch ms**, the note's envelope time; the replay engine paces
  notes by it.

## Example

```ts
const samples = createPerfSampleWindow({
  dispatchNote: (note) => store.dispatch(recordDiagnostic(note)),
  nowEpochMs: () => Date.now(),
  sources: RECORDER_PERF_SOURCES,
});
samples.frame(16.7, { drawCalls: 40, triangles: 12000, programs: 9 });
samples.finish(); // at Stop
```

## Tests

- `perf-sample-window.test.ts`: the window rotation and the final flush
  with fake timers, the no-AR window, null sources, the rejection slugs, the
  dropped-frame estimate from the previous window, a throwing source and
  dispatch, idempotent `finish`, the revisit switches and the GPS fix gap
  per window, the clock skew and the battery fields and their null cases.
- `perf-sample-window.property.test.ts`: one note per elapsed window plus
  the final one, each with its own window's frame count, in time order.

## Related

- `perf-sample-sources.ts.md`: the reads and the frame feed.
- `recording-session-handlers.ts.md`: starts it after `startSession`.
- `stop-recording.ts.md`: `stopLiveFeeds` finishes it.
