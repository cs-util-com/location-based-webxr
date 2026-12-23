/**
 * Physics demo entry point.
 *
 * It detects WebXR support and offers one of two modes: live AR physics on a
 * capable phone, or, on the desktop, a recorded walk replayed via the
 * framework's `startReplaySession`, so the physics can be developed without a
 * phone. Both reconstruct the room's mesh and let balls bounce off it.
 *
 * Logic lives in the tested modules (`mode-detection`, `replay-launch`,
 * `replay-playback`); this file is the DOM glue, covered by the Playwright
 * smoke test.
 */

import { detectArSupport, applyModeEntry } from "./mode-detection";
import { loadAndStartReplay, type ReplayLaunchSink } from "./replay-launch";
import { initRapier } from "./physics-world";
import { startArMode } from "./ar-mode";
import { shadowsEnabledFromSearch } from "./ar-shadows-wiring";
import {
  createVisibilityCounter,
  rebuildEnabledFromSearch,
} from "./shadow-diagnostics";
import { createPerfStatsOverlay } from "gps-plus-slam-app-framework/visualization/perf-stats-overlay";
import { guardSlidersIn } from "gps-plus-slam-app-framework/utils/slider-scroll-guard";
import { startReplayPhysics } from "./replay-physics";
import { createReplayPlayback } from "./replay-playback";

function requireEl<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element #${id}`);
  }
  return el as T;
}

function main(): void {
  // Every slider on the page: a vertical swipe that starts on one scrolls the
  // panel instead of editing it.
  guardSlidersIn(document);
  const app = requireEl("app");
  const overlay = requireEl("overlay");
  const modeScreen = requireEl("mode-screen");
  const capabilityMessage = requireEl("capability-message");
  const fileInput = requireEl<HTMLInputElement>("recording-input");
  const fileRow = requireEl("file-row");
  const startArButton = requireEl<HTMLButtonElement>("start-ar-button");
  const replayPanel = requireEl("replay-panel");
  const replayStatus = requireEl("replay-status");
  const playPauseButton = requireEl<HTMLButtonElement>("play-pause-button");
  const speedInput = requireEl<HTMLInputElement>("replay-speed");
  const speedValue = requireEl("replay-speed-value");
  const meshStyleSelect = requireEl<HTMLSelectElement>("mesh-style");
  const meshShaderSelect = requireEl<HTMLSelectElement>("mesh-shader");
  const statsEl = requireEl("stats");
  // The diagnostics line, its own element: the state behind a missing shadow
  // or collider can then be read off a phone's screen.
  const diagnosticsEl = requireEl("diagnostics");
  // The one rebuild of the shadow receiver after the start, on unless
  // `?rebuild=0`, so its effect can be compared on the same phone.
  const rebuild = rebuildEnabledFromSearch(window.location.search);
  // Page visibility from load on: a permission prompt can hide the page
  // before the AR session exists.
  const pageVisibility = createVisibilityCounter(document.visibilityState);
  document.addEventListener("visibilitychange", () =>
    pageVisibility.observe(document.visibilityState),
  );
  // The Shadows switch, shared by AR and the replay.
  const shadowToggle = requireEl<HTMLInputElement>("shadows-toggle");
  // AR shadows from the thrown balls, on unless `?shadows=0`.
  const shadows = shadowsEnabledFromSearch(window.location.search);
  // The shadow pixel e2e's hook; off in normal use.
  const shadowProbe =
    new URLSearchParams(window.location.search).get("shadowProbe") === "1";
  const replayControls = requireEl("replay-controls");

  // Always-on FPS / memory panel: mounted into the dom-overlay
  // layer so it composites over both the desktop scene and the AR camera feed. It
  // is driven per-frame from whichever loop is active (desktop rAF / AR XR frame).
  const perfStats = createPerfStatsOverlay(overlay);

  // Live AR: on a WebXR-capable device, "Start AR" launches a genuine AR physics
  // session (device-only — verified via `pnpm dev` on a phone). The play/pause +
  // speed row is replay-only, so it is hidden in AR; the mesh + physics controls
  // are shared. Detection is fire-and-forget so the replay listeners below wire
  // synchronously (a blocking await here would leave the file input briefly dead).
  //
  // The mode screen is EITHER-OR: a capable phone shows only "Start AR" (the
  // recording file-row is hidden); the desktop shows only the file-row. The
  // file-row defaults visible in the HTML, so the desktop path already works if
  // detection never resolves.
  void detectArSupport().then((supported) => {
    applyModeEntry(supported, { startArButton, fileRow });
    if (!supported) return;
    startArButton.addEventListener("click", () => {
      startArButton.disabled = true;
      capabilityMessage.hidden = false;
      capabilityMessage.textContent = "Starting AR…";
      // The start timings on the status line: a slow start is visible there.
      const tappedAtMs = performance.now();
      void initRapier().then(() =>
        startArMode({
          start: { tappedAtMs, physicsReadyAtMs: performance.now() },
          container: app,
          statsEl,
          diagnosticsEl,
          rebuild,
          pageHidden: () => pageVisibility.hidden(),
          meshStyleSelect,
          meshShaderSelect,
          shadows,
          shadowToggle,
          panel: requireEl("mesh-controls"),
          onFrame: () => perfStats.update(),
          onError: (message) => {
            startArButton.disabled = false;
            capabilityMessage.hidden = false;
            capabilityMessage.textContent = `⚠ ${message}`;
          },
          onStarted: () => {
            modeScreen.hidden = true;
            replayPanel.hidden = false;
            replayControls.hidden = true; // play/pause/speed are replay-only
            replayStatus.textContent =
              "AR running — tap a surface to drop a ball.";
          },
        }),
      );
    });
  });

  // Back on the mode screen with a message, ready for another recording. The
  // input is emptied because choosing the same file again fires no `change`.
  const showLoadError = (message: string): void => {
    replayPanel.hidden = true;
    modeScreen.hidden = false;
    fileInput.disabled = false;
    fileInput.value = "";
    capabilityMessage.hidden = false;
    capabilityMessage.textContent = `⚠ ${message}`;
  };

  const playback = createReplayPlayback({
    loadEngine: initRapier,
    wirePhysics: (controller) =>
      startReplayPhysics(controller, {
        meshStyleSelect,
        meshShaderSelect,
        statsEl,
        diagnosticsEl,
        onFrame: () => perfStats.update(),
        shadows,
        shadowToggle,
        shadowProbe,
      }),
    speed: () => Number(speedInput.value) || 1,
    onPhase(phase, controller) {
      const loading = phase === "loading";
      playPauseButton.disabled = loading;
      playPauseButton.textContent = loading
        ? "Loading…"
        : phase === "playing"
          ? "Pause"
          : "Play";
      replayStatus.textContent = loading
        ? "Loading the physics engine…"
        : `Replaying ${controller.getActionCount()} recorded actions: the mesh reconstructs as the walk plays back.`;
    },
    onStartFailed: showLoadError,
  });

  const sink: ReplayLaunchSink = {
    onLoading() {
      fileInput.disabled = true;
      capabilityMessage.hidden = false;
      capabilityMessage.textContent = "Loading recording…";
    },
    onReady(controller) {
      modeScreen.hidden = true;
      replayPanel.hidden = false;
      void playback.start(controller);
    },
    onError: showLoadError,
  };

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) {
      void loadAndStartReplay(file, app, sink);
    }
  });

  playPauseButton.addEventListener("click", () => playback.toggle());

  const applySpeed = (): void => {
    const factor = Number(speedInput.value) || 1;
    speedValue.textContent = `${factor}×`;
    playback.setSpeed(factor);
  };
  speedInput.addEventListener("input", applySpeed);
}

main();
