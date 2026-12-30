# trainer-adapter.ts

## Purpose

What the splat page asks of the graphics card before a run, and the words and names
the end of a run is told in.

## Public API

- `GpuProbe` - `ready`, `integrated`, `no-webgpu` (a browser without WebGPU) or
  `no-adapter` (one that has it but gives the page no graphics card, with the reason
  in `detail`, a sentence). `ready` and `integrated` carry the adapter's `limits`
  (`maxStorageBufferBindingSize`, `maxBufferSize`) when it reports both as positive
  numbers; `jobForCard` (`gpu-trainer.ts`) reads them.
- `probeWebGpu(gpu) -> Promise<GpuProbe>` - asks for a high-performance
  adapter. No `gpu` is `no-webgpu`; no adapter, a fallback adapter or any
  throw is `no-adapter`; vendor `intel` with an architecture that is not one of
  Intel's graphics-card families (Arc: `xe-hpg`, `xe2-hpg`), or an
  architecture or description naming integrated, UHD or Iris graphics, is
  `integrated`. `adapter.info` may say too little to be sure, so the page
  words this as likely. Never throws.
- `GpuLike`, `GpuAdapterLike` - the parts of `navigator.gpu` it reads.
- `saysMemoryRanOut(text)` - whether an error says that memory ran out, the card's or
  the page's; `MEMORY_RAN_OUT` is what the page says then.
- `Verdict` (`good`, `weak`, `poor`), `TrainedPositions` (`recorded`, `corrected`) and
  `VersionName` (`first`, `sharper`: earlier files tell two versions of a stretch
  apart) - names in a saved file (`../splat-view/splat-package-format.ts`).

## Tests

`trainer-adapter.test.ts`: every probe branch (missing, null adapter,
fallback, throwing, rejecting, built-in graphics, an Intel Arc card,
graphics card), and the memory limits passed on or left out. The words of an
error: `../splat-live/live-trainer.test.ts`.
