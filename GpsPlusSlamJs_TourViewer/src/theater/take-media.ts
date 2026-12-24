/**
 * A stored take made ready to be played: its voice decoded and measured, its
 * figure placed for every second.
 *
 * Sidecar: `take-media.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { placeFigure, type PlacedFigure } from "./figure-place";
import type { FigureSize } from "./head-body-map";
import { interpolatePose } from "./pose-track";
import { quietStretches, type QuietStretch } from "./quiet-stretches";
import type { StoredTake } from "./take-files";
import { measureVoice, mouthOf, type Mouth } from "./voice-loudness";
import { placeOf, type Place } from "./voice-sound";

export interface TakeMedia {
  /** Its second 0 is the take's; `null` when it cannot be decoded. */
  readonly buffer: AudioBuffer | null;
  /** How loud it is played, so that all voices are equally loud. */
  readonly gain: number;
  /** The figure `t` seconds into the take; `null` for a take in which the
   *  phone never knew its place. */
  readonly placedAt: (t: number) => PlacedFigure | null;
  readonly mouthAt: (t: number) => Mouth;
  /** How long the recording is, seconds; the scene may hold less of it. */
  readonly recordedS: number;
  /** In which it stands and says nothing, the longest first. */
  readonly quiet: readonly QuietStretch[];
}

/** A take nobody can see speaks from the middle of the stage. */
const NOWHERE: Pose = { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] };

/** Where the voice of `figure` comes from: from its head. */
export function voicePlace(figure: PlacedFigure | null): Place {
  if (figure === null) return placeOf(NOWHERE);
  const { feet, head, size = 1 } = figure;
  const [x, y, z] = head.position.map((v) => v * size) as [
    number,
    number,
    number,
  ];
  return placeOf({
    position: [feet[0] + x, feet[1] + y, feet[2] + z],
    rotation: head.rotation,
  });
}

/** Never rejects: a voice that cannot be decoded leaves the figure. */
export async function loadTake(
  { voice, track, start, lengthS }: StoredTake,
  size: FigureSize,
  decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>,
): Promise<TakeMedia> {
  const buffer = await voice
    .arrayBuffer()
    .then(decode)
    .catch(() => null);
  const measured =
    buffer &&
    measureVoice({
      samples: buffer.getChannelData(0),
      rate: buffer.sampleRate,
    });

  const at = (t: number): Pose | null =>
    interpolatePose(track, t, { hold: true });
  const first = at(track.times[0] ?? 0);
  const place = first && placeFigure(first, size, start.stand);
  const placedAt = (t: number): PlacedFigure | null => {
    const pose = at(t);
    return pose && place ? place(pose) : null;
  };
  return {
    buffer,
    gain: measured?.gain ?? 1,
    placedAt,
    recordedS: lengthS,
    mouthAt: (t) => mouthOf(measured?.at(t) ?? 0),
    quiet: quietStretches(
      track,
      buffer === null ? null : (t) => measured?.at(t) ?? 0,
      lengthS,
    ),
  };
}
