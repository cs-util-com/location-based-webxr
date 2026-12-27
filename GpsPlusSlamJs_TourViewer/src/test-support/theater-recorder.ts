/** Test-only: a recorder and a microphone that do only what a test says. */

export class FakeRecorder extends EventTarget {
  static last: FakeRecorder;
  static isTypeSupported = (format: string): boolean =>
    format.startsWith("audio/webm");
  state: RecordingState = "inactive";
  readonly mimeType = "audio/webm;codecs=opus";
  /** The bytes of the last slice, which comes with the stop. */
  onStop: number[] | null = null;
  /** It never answers a stop. */
  isDead = false;

  constructor() {
    super();
    FakeRecorder.last = this;
  }
  start(): void {
    this.state = "recording";
  }
  stop(): void {
    this.state = "inactive";
    if (this.isDead) return;
    if (this.onStop) this.slice(this.onStop);
    this.dispatchEvent(new Event("stop"));
  }
  slice(bytes: readonly number[]): void {
    const data = new Blob([new Uint8Array(bytes)]);
    this.dispatchEvent(Object.assign(new Event("dataavailable"), { data }));
  }
}

/** A microphone's stream, and its track to end it. */
export function fakeMicStream(): { stream: MediaStream; track: EventTarget } {
  const track = new EventTarget();
  const stream = {
    getAudioTracks: () => [track],
    getTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, track };
}
