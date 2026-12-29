/**
 * Why a splat page cannot go on with this browser, this device or this
 * recording, in words for the person in front of it. Pure.
 *
 * @see refusal-words.ts.md
 */

import type { TrainerPageState } from "./trainer-page-slice.js";

export function refusalWords(r: NonNullable<TrainerPageState["refusal"]>): {
  readonly head: string;
  readonly body: readonly string[];
} {
  if (r.kind === "no-webgpu") {
    return {
      head: "This browser cannot make splats",
      body: [
        "Making a splat uses the graphics card through a feature called WebGPU. This browser does not offer it, or it is switched off.",
        "Update this browser, or open the page in a current Chrome or Edge, here or on another device. Your recording stays where it is.",
      ],
    };
  }
  if (r.kind === "no-adapter") {
    return {
      head: "This page gets no graphics card",
      body: [
        `Making a splat needs the graphics card. This browser knows how to use one, but gives this page none. ${r.reason ?? ""}`.trim(),
        "Restart or update the browser, or open the page in another browser or on another device. Your recording stays where it is.",
      ],
    };
  }
  const noDepth = r.code === "no-depth";
  return {
    head: noDepth
      ? "This recording has no depth"
      : "This recording cannot be used",
    body: [
      r.reason ?? "The file could not be read as a recording.",
      noDepth
        ? "Record the place again on a phone that records depth."
        : "Record the place again with the current recorder app.",
    ],
  };
}
