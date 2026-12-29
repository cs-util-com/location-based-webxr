/**
 * A stored take made ready to be played: its voice decoded and measured, its
 * figure placed for every second.
 *
 * Sidecar: `take-media.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { isCarried, placeFigure, type PlacedFigure } from "./figure-place";
import type { FigureSize } from "./head-body-map";
import { placeLed, seenHead } from "./led-figure";
import { correctedTrack } from "./movement";
import { movesAlike, type MovementSettings } from "./movement-settings";
import { interpolatePose, type PoseTrack } from "./pose-track";
import { quietStretches, type QuietStretch } from "./quiet-stretches";
import type { StoredTake } from "./take-files";
import { speechBlocks } from "./speech-blocks";
import type { SpeechBlock } from "./speech-lanes";
import { measureVoice, mouthOf, type Mouth } from "./voice-loudness";
import { placeOf, type Place } from "./voice-sound";

interface Voice {
  /** Its second 0 is the take's; `null` when it cannot be decoded. */
  readonly buffer: AudioBuffer | null;
  /** How loud it is played, so that all voices are equally loud. */
  readonly gain: number;
  /** How loud it is at `t` seconds, 0 to 1 against its own loud moments;
   *  `null` when it cannot be decoded. */
  readonly loudnessAt: ((t: number) => number) | null;
  /** How long the recording is, seconds; the scene may hold less of it. */
  readonly recordedS: number;
}

/** A take as a figure of one size plays it. */
export interface TakeMedia extends Voice {
  /** The figure `t` seconds into the take; `null` for a take in which the
   *  phone never knew its place. */
  readonly placedAt: (t: number) => PlacedFigure | null;
  readonly mouthAt: (t: number) => Mouth;
  /** In which it stands and says nothing, the longest first. */
  readonly quiet: readonly QuietStretch[];
}

/** The same as it was recorded. */
interface RecordedTake extends TakeMedia {
  /** The same with its movement corrected; itself where nothing is. What was
   *  asked for last is kept: the same object for the same settings. */
  readonly correctedBy: (movement: MovementSettings) => TakeMedia;
}

/** What was recorded, whoever plays it. */
export interface Recording extends Voice {
  /** What is said in it, in its order; `null` when it cannot be decoded. */
  readonly speeches: readonly SpeechBlock[] | null;
  /** The phone knew its place in it. */
  readonly isPlaced: boolean;
  /** Some of the way on which its figure was led is missing: from there on
   *  the figure is carried. Not there for a take that was not led. */
  readonly isWayShort?: boolean;
  /** As a figure of this size plays it. What was asked for last is kept: the
   *  same object for the same size. */
  readonly playedBy: (size: FigureSize) => RecordedTake;
}

/** A take nobody can see speaks from the middle of the stage. */
const NOWHERE: Pose = { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] };

/** Where the voice of `figure` comes from: from its head. */
export function voicePlace(figure: PlacedFigure | null): Place {
  if (figure === null) return placeOf(NOWHERE);
  const { feet, size = 1 } = figure;
  const head = seenHead(figure);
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

const isSameSize = (a: FigureSize, b: FigureSize): boolean =>
  a.sizeM === b.sizeM && a.headM === b.headM;

/** `make`, which gives again what it made last when it is asked for alike. */
function lastOf<By, Made>(
  isAlike: (a: By, b: By) => boolean,
  make: (by: By) => Made,
): (by: By) => Made {
  let last: { readonly by: By; readonly is: Made } | null = null;
  return (by) => {
    if (last === null || !isAlike(last.by, by)) last = { by, is: make(by) };
    return last.is;
  };
}

/** Never rejects: a voice that cannot be decoded leaves the figure. */
export async function loadTake(
  { voice, track, start, recordedS, led }: StoredTake,
  decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>,
): Promise<Recording> {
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

  const loudnessAt = (t: number): number => measured?.at(t) ?? 0;
  const spoken: Voice = {
    buffer,
    gain: measured?.gain ?? 1,
    loudnessAt: buffer === null ? null : loudnessAt,
    recordedS,
  };

  const poseAt = (of: PoseTrack, t: number): Pose | null =>
    interpolatePose(of, t, { hold: true });
  // Of the recording, whatever is corrected: the figure stays where it stood.
  const first = poseAt(track, track.times[0] ?? 0);
  const quietIn = (of: PoseTrack): readonly QuietStretch[] =>
    quietStretches(of, spoken.loudnessAt, recordedS);
  const quiet = quietIn(track);

  /** By what a figure of `size` is placed at each second. */
  function placeOfTake(
    size: FigureSize,
  ): ((t: number, phone: Pose) => PlacedFigure) | null {
    if (first === null) return null;
    // Who is played from inside is nobody's puppet.
    if (led && led.track.times.length > 0 && isCarried(size.sizeM)) {
      return placeLed(led, size, (t) => poseAt(track, t) ?? first);
    }
    const carry = placeFigure(first, size, start.stand);
    return (_t, phone) => carry(phone);
  }

  function playedBy(size: FigureSize): RecordedTake {
    const place = placeOfTake(size);
    const placedIn = (of: PoseTrack) => (t: number) => {
      const pose = poseAt(of, t);
      return pose && place ? place(t, pose) : null;
    };
    const media: TakeMedia = {
      ...spoken,
      mouthAt: (t) => mouthOf(loudnessAt(t)),
      placedAt: placedIn(track),
      quiet,
    };
    const correctedBy = lastOf(movesAlike, (by: MovementSettings) => {
      const corrected = correctedTrack(track, by);
      return corrected === track
        ? media
        : {
            ...media,
            placedAt: placedIn(corrected),
            quiet: quietIn(corrected),
          };
    });
    return { ...media, correctedBy };
  }
  return {
    ...spoken,
    speeches: buffer === null ? null : speechBlocks(measured, recordedS),
    isPlaced: first !== null,
    ...(led && { isWayShort: led.isShort }),
    playedBy: lastOf(isSameSize, playedBy),
  };
}
