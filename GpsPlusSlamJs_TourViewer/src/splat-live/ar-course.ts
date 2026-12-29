/** One session. Only the raw diagnostic samples and session handle live outside Redux. */
import type { ArPosition, ArSample } from "./ar-numbers.js";
import { measurePart } from "./ar-numbers.js";
import { liveActions as A, AR_PARTS, PART_SECONDS } from "./live-slice.js";
import type { LiveRunDeps } from "./live-run.js";

interface ArEvents {
  ready(features: readonly string[], close: () => void): void;
  frame(pose: ArPosition | null): void;
  readonly reset: () => void;
}
export type RequestAr = (events: ArEvents) => Promise<void>;

export function createCourse(
  { store, now, log }: LiveRunDeps,
  pace: (share: number) => void,
) {
  const state = () => store.getState().ar;
  const samples: ArSample[] = [];
  let end: (() => void) | undefined;
  const elapsed = () => now() - state().since;
  function record(sample: Omit<ArSample, "ms">) {
    if (state().status === "running")
      samples.push({ ...sample, ms: elapsed() });
  }
  function measure(early: boolean) {
    const { part, since } = state();
    const at = now();
    const result = measurePart(
      samples,
      early ? at - since : PART_SECONDS * 1000,
    );
    samples.length = 0;
    log.line(
      `AR part ${String(part)} ${AR_PARTS[part - 1]?.label ?? ""} ${JSON.stringify(result)}`,
      true,
    );
    store.dispatch(A.arMeasured({ at, result, early }));
  }
  function frame(pose: ArPosition | null) {
    const { part, left, results } = state();
    if (results.length === part) return;
    if (elapsed() >= PART_SECONDS * 1000) {
      measure(false);
      const next = AR_PARTS[part];
      if (!next) {
        end?.();
        return;
      }
      pace(next.share);
    } else if (Math.ceil(PART_SECONDS - elapsed() / 1000) !== left) {
      store.dispatch(A.arTick(now()));
    }
    record({ pose });
  }
  return {
    steps: (steps: number) => record({ steps }),
    stop: () => end?.(),
    async run(request: RequestAr) {
      try {
        await request({
          ready(features, close) {
            end = close;
            log.line(
              "AR features granted: " + (features.join(", ") || "not reported"),
              true,
            );
            store.dispatch(A.arStarted(now()));
            if (store.getState().phase === "failed") close();
          },
          frame,
          reset: () => record({ reset: true }),
        });
      } catch (err) {
        log.line("AR test failed: " + String(err), true);
      } finally {
        end = undefined;
        const { part, results } = state();
        if (results.length < AR_PARTS.length) {
          if (results.length < part) measure(true);
          log.line("AR session ended early", true);
        }
        store.dispatch(A.arEnded());
        pace(1);
      }
    },
  };
}
