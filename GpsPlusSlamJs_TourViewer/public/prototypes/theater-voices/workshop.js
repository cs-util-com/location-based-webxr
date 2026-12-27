// The page's side of the worker: asks, waits, and opens a new worker when one
// has died.

export function createWorkshop() {
  let worker = null;
  let count = 0;
  const waiting = new Map();

  function open() {
    const made = new Worker(new URL("./render-worker.js", import.meta.url), { type: "module" });
    made.addEventListener("message", ({ data }) => {
      const { resolve, reject } = waiting.get(data.id) ?? {};
      waiting.delete(data.id);
      if (data.error === undefined) resolve?.(data.answer);
      else reject?.(new Error(data.error));
    });
    const died = (event) => {
      made.terminate();
      worker = null;
      for (const { reject } of waiting.values()) reject(new Error(event.message || "the worker stopped"));
      waiting.clear();
    };
    made.addEventListener("error", died);
    made.addEventListener("messageerror", died);
    return made;
  }

  function ask(kind, what) {
    worker ??= open();
    count += 1;
    const id = count;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, kind, ...what });
    });
  }

  let held = null;
  return {
    /** Hands over a recording and measures its pitch, once.
     *  @returns {Promise<{ ms: number, span: { from: number, to: number }, voiceHz: number }>} */
    async load(recording) {
      const answer = ask("load", recording);
      // What the worker holds for all that is asked from now on: it answers in
      // order.
      const mine = { recording, worker };
      held = mine;
      try {
        return await answer;
      } catch (error) {
        if (held === mine) held = null;
        throw error;
      }
    },
    /** @returns {Promise<{ ms: number, samples: Float32Array }>} */
    async render(recording, method, voice) {
      const isHeld = held?.recording === recording && held.worker === worker && worker;
      // Not waited for in between, or another recording could come first.
      const loaded = isHeld ? null : this.load(recording);
      const { pitch, size, rough, tremble } = voice;
      const made = ask("render", { method, voice: { pitch, size, rough, tremble } });
      return (await Promise.all([made, loaded]))[0];
    },
  };
}
