/**
 * The page's side of the changed voices: takes wishes, has the worker make
 * them one by one, and keeps the last results. A newer wish for a voice
 * replaces the older one; other voices' wishes stay.
 *
 * Sidecar: `voice-workshop.ts.md`.
 */

import type { VoicePitch } from "./pitch";
import type { VoiceAnswer, VoiceMessage } from "./voice-protocol";
import { isUnchanged, soundsLike, type VoiceSettings } from "./voice-settings";

/** The part of a `Worker` that is used, so that a test can fake it. */
export interface VoiceWorker {
  postMessage(message: VoiceMessage, transfer: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<VoiceAnswer>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
}

/** A recording. Its samples are what it is known by, and never change. */
interface Sound {
  readonly samples: Float32Array;
  readonly rate: number;
}

export interface VoiceWorkshop {
  /** Finds the pitch ahead of the first change. */
  analyse(sound: Sound): Promise<void>;
  /**
   * The changed voice, as long as the recording; the recording's own samples
   * when nothing is changed. `null`: a newer wish for this recording replaced
   * this one, or the workshop is closed. The result is shared: not to be
   * written to.
   */
  render(sound: Sound, settings: VoiceSettings): Promise<Float32Array | null>;
  dispose(): void;
}

/** Bytes of results that are kept: four minutes of speech at 48 kHz. */
const MOST_KEPT = 48e6;
/** A worker this long without an answer is dead, ms: some of them are ended
 *  without a word. The first job also loads the library. */
const PATIENCE_MS = 30_000;
/** And this much more for each second of sound: about fifteen times what a
 *  phone needs. */
const PATIENCE_MS_PER_S = 200;

interface Promised<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (error: Error) => void;
}

function promised<T>(): Promised<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => ([resolve, reject] = [yes, no]));
  return { promise, resolve, reject };
}

interface Wish extends Promised<Float32Array | null> {
  readonly settings: VoiceSettings;
}

/** What is known of one recording, and what is wanted of it. */
interface Voice {
  pitch: VoicePitch | null;
  analysis: Promised<void> | null;
  /** The latest wish, until it is fulfilled. */
  wish: Wish | null;
  /** Workers that died over what is wanted now, since the last answer. */
  deaths: number;
}

interface Run {
  readonly job: number;
  readonly voice: Voice;
  readonly sound: Sound;
  readonly wish: Wish | null;
  readonly watch: ReturnType<typeof setTimeout>;
}

interface Kept {
  readonly voice: Voice;
  readonly settings: VoiceSettings;
  readonly samples: Float32Array;
}

/** The results, up to `most` bytes; the longest unused go first. */
function createShelf(most: number) {
  let kept: readonly Kept[] = [];
  const same = (a: Kept, voice: Voice, settings: VoiceSettings): boolean =>
    a.voice === voice && soundsLike(a.settings, settings);
  return {
    take(voice: Voice, settings: VoiceSettings): Float32Array | null {
      const found = kept.find((k) => same(k, voice, settings));
      if (found === undefined) return null;
      kept = [...kept.filter((k) => k !== found), found];
      return found.samples;
    },
    put(one: Kept): void {
      if (one.samples.byteLength > most) return;
      kept = [...kept.filter((k) => !same(k, one.voice, one.settings)), one];
      let bytes = kept.reduce((sum, k) => sum + k.samples.byteLength, 0);
      while (bytes > most) {
        bytes -= kept[0]!.samples.byteLength;
        kept = kept.slice(1);
      }
    },
    clear(): void {
      kept = [];
    },
  };
}

export function createVoiceWorkshop(
  spawn: () => VoiceWorker = spawnVoiceWorker,
  mostKept: number = MOST_KEPT,
): VoiceWorkshop {
  const voices = new WeakMap<Float32Array, Voice>();
  /** The voices with something to do, in their order. */
  const queue = new Map<Voice, Sound>();
  const shelf = createShelf(mostKept);
  let worker: VoiceWorker | null = null;
  let run: Run | null = null;
  let jobs = 0;
  let isClosed = false;

  function voiceOf({ samples }: Sound): Voice {
    const known = voices.get(samples);
    if (known !== undefined) return known;
    const voice = { pitch: null, analysis: null, wish: null, deaths: 0 };
    voices.set(samples, voice);
    return voice;
  }

  function live(): VoiceWorker {
    if (worker !== null) return worker;
    const mine = spawn();
    const ifMine = (then: () => void) => (): void => {
      if (worker === mine) then();
    };
    mine.onmessage = ({ data }) => {
      if (worker === mine && run?.job === data.job) hear(run, data);
    };
    mine.onerror = ifMine(() => lose("the voice worker stopped"));
    mine.onmessageerror = ifMine(() =>
      lose("the voice worker's answer cannot be read"),
    );
    worker = mine;
    return mine;
  }

  /** Sends the next job when the worker is free. */
  function next(): void {
    if (run !== null) return;
    for (const [voice, sound] of queue) {
      queue.delete(voice);
      if (voice.wish === null && voice.analysis === null) continue;
      send(voice, sound);
      return;
    }
  }

  function send(voice: Voice, sound: Sound): void {
    const { rate } = sound;
    const patience =
      PATIENCE_MS + (PATIENCE_MS_PER_S * sound.samples.length) / rate;
    const { wish } = voice;
    run = {
      job: ++jobs,
      voice,
      sound,
      wish,
      watch: setTimeout(
        () => lose("the voice worker does not answer"),
        patience,
      ),
    };
    try {
      const samples = sound.samples.slice();
      live().postMessage(
        {
          job: run.job,
          samples,
          rate,
          pitch: voice.pitch,
          settings: wish?.settings ?? null,
        },
        [samples.buffer],
      );
    } catch (error) {
      lose(error instanceof Error ? error.message : String(error));
    }
  }

  function endRun(): void {
    if (run !== null) clearTimeout(run.watch);
    run = null;
  }

  function hear({ voice, wish }: Run, answer: VoiceAnswer): void {
    if ("failed" in answer) {
      lose(answer.failed);
      return;
    }
    endRun();
    voice.pitch = answer.pitch;
    voice.deaths = 0;
    voice.analysis?.resolve();
    voice.analysis = null;
    if (wish !== null && answer.samples !== null) {
      shelf.put({ voice, settings: wish.settings, samples: answer.samples });
      if (voice.wish === wish) voice.wish = null;
      wish.resolve(answer.samples);
    }
    next();
  }

  /** The worker is given up. What it was doing is tried once more, behind the
   *  other voices, by a new one. */
  function lose(reason: string): void {
    const lost = run;
    endRun();
    worker?.terminate();
    worker = null;
    if (lost !== null) {
      const { voice, sound, wish } = lost;
      const isWanted = wish === null || voice.wish === wish;
      if (isWanted) voice.deaths += 1;
      if (voice.deaths < 2) {
        queue.set(voice, sound);
      } else {
        voice.deaths = 0;
        const error = new Error(reason);
        voice.analysis?.reject(error);
        voice.analysis = null;
        if (voice.wish === wish) {
          wish?.reject(error);
          voice.wish = null;
        }
      }
    }
    next();
  }

  /** The voice's older wish ends, and the work on it. */
  function replaceWish(voice: Voice, wish: Wish | null): void {
    const old = voice.wish;
    voice.wish = wish;
    if (old === null) return;
    voice.deaths = 0;
    old.resolve(null);
    if (run?.wish === old) worker?.postMessage({ stop: run.job }, []);
  }

  return {
    analyse(sound) {
      const voice = voiceOf(sound);
      if (isClosed || voice.pitch !== null) return Promise.resolve();
      if (voice.analysis === null) {
        voice.analysis = promised();
        // A job that is under way for this voice brings the pitch.
        if (run?.voice !== voice) queue.set(voice, sound);
      }
      const { promise } = voice.analysis;
      next();
      return promise;
    },
    render(sound, settings) {
      if (isClosed) return Promise.resolve(null);
      const voice = voiceOf(sound);
      if (voice.wish !== null && soundsLike(voice.wish.settings, settings)) {
        return voice.wish.promise;
      }
      const ready = isUnchanged(settings)
        ? sound.samples
        : shelf.take(voice, settings);
      if (ready !== null) {
        replaceWish(voice, null);
        return Promise.resolve(ready);
      }
      const wish = { settings, ...promised<Float32Array | null>() };
      replaceWish(voice, wish);
      queue.set(voice, sound);
      next();
      return wish.promise;
    },
    dispose() {
      isClosed = true;
      const waiting = [...queue.keys(), ...(run === null ? [] : [run.voice])];
      endRun();
      worker?.terminate();
      worker = null;
      queue.clear();
      shelf.clear();
      for (const voice of waiting) {
        voice.wish?.resolve(null);
        voice.analysis?.resolve();
      }
    },
  };
}

/** The device seam: the real worker (not unit-tested). */
function spawnVoiceWorker(): VoiceWorker {
  return new Worker(new URL("./voice.worker.ts", import.meta.url), {
    type: "module",
  });
}
