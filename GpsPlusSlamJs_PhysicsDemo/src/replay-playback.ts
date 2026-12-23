/**
 * Replay playback: the start order of a desktop replay and its play/pause
 * state.
 *
 * Playback starts only once the physics is wired. A replay store keeps only
 * its NEWEST depth sample, and the occupancy view starts from that one, so
 * every sample dispatched before the view listens is missing from the mesh.
 *
 * @see replay-playback.ts.md
 */

import type { ReplaySessionController } from "gps-plus-slam-app-framework/state/replay-session";

/**
 * - `loading`: the physics engine is not ready, nothing is replayed yet.
 * - `playing` / `paused`: what the play/pause button toggles.
 */
export type ReplayPlaybackPhase = "loading" | "playing" | "paused";

export interface ReplayPlaybackDeps {
  /** Resolves once physics can be created; called again for every replay. */
  readonly loadEngine: () => Promise<void>;
  /** Wires the occupancy view and the physics; returns their disposer. */
  readonly wirePhysics: (controller: ReplaySessionController) => () => void;
  /** The playback speed, read when playback starts. */
  readonly speed: () => number;
  /** Shows the phase of the active replay. */
  readonly onPhase: (
    phase: ReplayPlaybackPhase,
    controller: ReplaySessionController,
  ) => void;
  /** The active replay could not start; it is released. */
  readonly onStartFailed: (message: string) => void;
}

export interface ReplayPlayback {
  /**
   * Replace the active replay by `controller` and play it once its physics is
   * wired. Resolves when it plays, failed to start, or was itself replaced.
   */
  start(controller: ReplaySessionController): Promise<void>;
  /** Play or pause; does nothing while loading or without a replay. */
  toggle(): void;
  /** Change the speed of the active replay. */
  setSpeed(factor: number): void;
}

export function createReplayPlayback(deps: ReplayPlaybackDeps): ReplayPlayback {
  let active: ReplaySessionController | null = null;
  let disposePhysics: (() => void) | null = null;
  let phase: ReplayPlaybackPhase = "loading";

  const setPhase = (
    next: ReplayPlaybackPhase,
    controller: ReplaySessionController,
  ): void => {
    phase = next;
    deps.onPhase(next, controller);
  };

  // Forgotten before it is disposed, so a throwing disposer cannot leave a
  // half-released replay behind as the active one.
  const release = (): void => {
    const physics = disposePhysics;
    const controller = active;
    disposePhysics = null;
    active = null;
    physics?.();
    controller?.dispose();
  };

  return {
    async start(controller): Promise<void> {
      release();
      active = controller;
      setPhase("loading", controller);
      try {
        await deps.loadEngine();
        // Replaced while the engine loaded: this controller is disposed.
        if (active !== controller) return;
        disposePhysics = deps.wirePhysics(controller);
      } catch (err) {
        if (active !== controller) return;
        const reason = err instanceof Error ? err.message : String(err);
        deps.onStartFailed(
          `The physics could not start: ${reason}. Load the recording again to retry.`,
        );
        release();
        return;
      }
      setPhase("playing", controller);
      void controller.play(deps.speed());
    },
    toggle(): void {
      if (!active || phase === "loading") return;
      if (phase === "playing") {
        active.pause();
        setPhase("paused", active);
      } else {
        setPhase("playing", active);
        void active.resume();
      }
    },
    setSpeed(factor): void {
      active?.setSpeed(factor);
    },
  };
}
