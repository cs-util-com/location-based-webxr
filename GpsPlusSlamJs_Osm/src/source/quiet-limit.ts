/**
 * A limit on how long a download may stay QUIET, not on how long it takes.
 *
 * A limit on the whole download has to guess the size and the line: it cuts a
 * large file on a slow line while its bytes are still coming, and it notices a
 * dead connection only at its very end. The time without anything new says
 * which of the two it is, whatever the size.
 *
 * @see quiet-limit.ts.md
 */

/** Into how many parts the limit is cut; see `begin`. */
const PARTS = 10;

export class QuietLimit {
  private readonly controller = new AbortController();
  private readonly limitMs: number;
  private timer: ReturnType<typeof setInterval> | undefined;

  /** Starts to count at once. End it with `stop()`, or its timer goes on. */
  constructor(limitMs: number) {
    this.limitMs = limitMs;
    this.begin();
  }

  /** Aborts with a `TimeoutError` once nothing came for the whole limit. */
  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** Something arrived: the count starts anew. */
  heard(): void {
    if (this.timer === undefined) return;
    this.stop();
    this.begin();
  }

  /** Ends the count; the signal stays as it is. */
  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** `response.text()`, where every piece of the body counts as heard. */
  readText(response: Response): Promise<string> {
    const body = response.body?.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform: (piece, out) => {
          this.heard();
          out.enqueue(piece);
        },
      }),
    );
    return (body === undefined ? response : new Response(body)).text();
  }

  /**
   * COUNTED IN PARTS, not with one timer: when the thread was busy (a city
   * being built) or the device slept for longer than the limit, one timer would
   * be due at once and end a download whose bytes are waiting in the queue. An
   * interval that was held up fires once, so such a pause counts as one part.
   */
  private begin(): void {
    let quiet = 0;
    this.timer = setInterval(() => {
      quiet++;
      if (quiet < PARTS) return;
      this.stop();
      this.controller.abort(
        new DOMException(
          `nothing arrived for ${this.limitMs} ms`,
          "TimeoutError",
        ),
      );
    }, this.limitMs / PARTS);
  }
}
