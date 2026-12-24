/**
 * The microphone: opened with the browser's voice processing all on or all
 * off, watched while it runs, recorded in chunks that are handed on as they
 * come, and the recording decoded. Nothing here stores the sound.
 *
 * Sidecar: `mic-recorder.ts.md`.
 */

/** Decoded sound: one channel, -1 to 1. */
export interface Sound {
  readonly samples: Float32Array;
  readonly rate: number;
}

/** One moment of a recording. */
export interface DurationMark {
  /** How long the recorder had run, ms. */
  readonly wallMs: number;
  /** How much sound the file held by then, ms. */
  readonly decodedMs: number;
}

/** Which microphone; its own name never leaves the page. */
export type MicKind = "phone" | "bluetooth" | "wired" | "other";

export function micKind(label: string): MicKind {
  if (/speakerphone|earpiece/i.test(label)) return "phone";
  if (/bluetooth/i.test(label)) return "bluetooth";
  if (/wired|usb|headset/i.test(label)) return "wired";
  return "other";
}

/** One time the phone gave silence instead of the microphone's sound. */
interface Mute {
  /** After the measured part began; negative: before it. */
  readonly atMs: number;
  /** `null`: it had not ended. */
  readonly forMs: number | null;
}

export interface MicHealth {
  readonly kind: MicKind;
  readonly endedEarly: boolean;
  /** Only those that spoil what is measured. */
  readonly timesMuted: number;
  /** The first ones, whatever they spoil. */
  readonly mutes: readonly Mute[];
  readonly mutedAtEnd: boolean;
  /** What the browser really set, which may differ from what was asked. */
  readonly processing: {
    readonly echoCancellation: boolean | null;
    readonly noiseSuppression: boolean | null;
    readonly autoGainControl: boolean | null;
  };
}

export interface OpenMic {
  readonly stream: MediaStream;
  /** Its state so far; read it before `close`. Measured from that time on. */
  health(measuredFromMs: number): MicHealth;
  close(): void;
}

/**
 * A microphone may be muted for a moment while it starts. Each mute is judged
 * alone rather than summed: a single long gap spoils a click, while repeated
 * shorter mutes remain visible in `mutes` (with their times) for the file.
 */
const MUTE_SPOILS_MS = 300;
const MUTES_TOLD = 10;

const flag = (value: unknown): boolean | null =>
  typeof value === "boolean" ? value : null;

/**
 * Opens the phone's own microphone where the browser names it (a connected
 * headset would otherwise offer its own), else the default one. "Headset
 * earpiece" is the phone's too but is not asked for: Chrome on Android moves
 * the sound along with the microphone, and that one plays at the ear. The same
 * can move the sound of connected earphones to the phone's speaker, so the
 * page asks where the clicks were heard.
 */
export async function openMic(
  devices: Pick<MediaDevices, "getUserMedia" | "enumerateDevices">,
  processing: boolean,
): Promise<OpenMic> {
  const phone = (await devices.enumerateDevices()).find(
    (d) => d.kind === "audioinput" && /speakerphone/i.test(d.label),
  );
  const stream = await devices.getUserMedia({
    audio: {
      echoCancellation: processing,
      noiseSuppression: processing,
      autoGainControl: processing,
      ...(phone === undefined ? {} : { deviceId: { exact: phone.deviceId } }),
    },
  });
  const track = stream.getAudioTracks()[0]!;
  const mutes: { from: number; to: number | null }[] = [];
  const onMute = (): void => {
    if (mutes.at(-1)?.to === null) return;
    mutes.push({ from: performance.now(), to: null });
  };
  if (track.muted) onMute();
  track.addEventListener("mute", onMute);
  track.addEventListener("unmute", () => {
    const last = mutes.at(-1);
    if (last?.to === null) last.to = performance.now();
  });
  return {
    stream,
    health(measuredFromMs) {
      const set = track.getSettings();
      return {
        kind: micKind(track.label),
        endedEarly: track.readyState === "ended",
        timesMuted: mutes.filter(
          ({ from, to }) =>
            to === null ||
            to - Math.max(from, measuredFromMs) >= MUTE_SPOILS_MS,
        ).length,
        mutes: mutes.slice(0, MUTES_TOLD).map(({ from, to }) => ({
          atMs: from - measuredFromMs,
          forMs: to === null ? null : to - from,
        })),
        mutedAtEnd: track.muted,
        processing: {
          echoCancellation: flag(set.echoCancellation),
          noiseSuppression: flag(set.noiseSuppression),
          autoGainControl: flag(set.autoGainControl),
        },
      };
    },
    close() {
      for (const t of stream.getTracks()) t.stop();
    },
  };
}

const FORMATS = ["audio/webm;codecs=opus", "audio/mp4;codecs=opus"] as const;

/** The formats this browser can record, the preferred one first. */
export function recordableFormats(): string[] {
  return FORMATS.filter((f) => MediaRecorder.isTypeSupported(f));
}

export interface Recorded {
  readonly timesliceMs: number;
  readonly format: string;
  /** When `start()` was called, ms on the page's clock. */
  readonly startedMs: number;
  readonly chunks: readonly { readonly t: number; readonly data: Blob }[];
  readonly error: string | null;
}

export interface Recording {
  stop(): Promise<Recorded>;
}

/** What a recording says while it runs. */
interface RecordingListener {
  /** One chunk with sound, as soon as the browser gives it. */
  readonly onSlice?: (voice: Blob) => void;
  /** Called once when the microphone or the recorder ends unasked, with the
   *  reason in a few words. A last chunk may still follow. */
  readonly onLost?: (reason: string) => void;
}

export function startRecording(
  stream: MediaStream,
  timesliceMs: number,
  { onSlice, onLost }: RecordingListener = {},
): Recording {
  const mimeType = recordableFormats()[0];
  const recorder = new MediaRecorder(
    stream,
    mimeType === undefined ? {} : { mimeType },
  );
  const chunks: { t: number; data: Blob }[] = [];
  let error: string | null = null;
  /** Whether it was asked to end, or has already said that it did. */
  let isOver = false;
  const lost = (reason: string): void => {
    if (isOver) return;
    isOver = true;
    onLost?.(reason);
  };
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data.size > 0) {
      chunks.push({ t: event.timeStamp, data: event.data });
      onSlice?.(event.data);
    }
  });
  recorder.addEventListener("error", (event) => {
    const cause: unknown = event.error;
    error = cause instanceof Error ? cause.name : "unknown";
    lost(error);
  });
  for (const track of stream.getAudioTracks()) {
    track.addEventListener("ended", () => lost("microphone ended"));
  }
  // A track that ends stops the recorder by itself.
  const stopped = new Promise<void>((resolve) =>
    recorder.addEventListener(
      "stop",
      () => {
        lost("recorder stopped");
        resolve();
      },
      { once: true },
    ),
  );
  const startedMs = performance.now();
  recorder.start(timesliceMs);
  return {
    async stop() {
      isOver = true;
      if (recorder.state !== "inactive") recorder.stop();
      await stopped;
      return {
        timesliceMs,
        format: recorder.mimeType,
        startedMs,
        chunks,
        error,
      };
    },
  };
}

const DECODE_RATE = 48_000;

/** The first `count` chunks as sound; `null` when they cannot be decoded. */
export async function decodeChunks(
  recorded: Recorded,
  count = recorded.chunks.length,
): Promise<Sound | null> {
  const parts = recorded.chunks.slice(0, count).map((c) => c.data);
  if (parts.length === 0) return null;
  try {
    const bytes = await new Blob(parts, {
      type: recorded.format,
    }).arrayBuffer();
    const context = new OfflineAudioContext(1, 1, DECODE_RATE);
    const buffer = await context.decodeAudioData(bytes);
    return { samples: buffer.getChannelData(0), rate: buffer.sampleRate };
  } catch {
    return null;
  }
}

const MARK_PARTS = [0.25, 0.5, 0.75, 1] as const;

/** How much sound the file held at four moments of the recording. */
export async function durationMarks(
  recorded: Recorded,
): Promise<DurationMark[]> {
  const marks: DurationMark[] = [];
  // A short recording has fewer moments; a repeated one shows no growth.
  const counts = new Set(
    MARK_PARTS.map((part) => Math.round(recorded.chunks.length * part)),
  );
  for (const count of counts) {
    const last = recorded.chunks[count - 1];
    const sound = await decodeChunks(recorded, count);
    if (last === undefined || sound === null) continue;
    marks.push({
      wallMs: last.t - recorded.startedMs,
      decodedMs: (sound.samples.length / sound.rate) * 1000,
    });
  }
  return marks;
}
