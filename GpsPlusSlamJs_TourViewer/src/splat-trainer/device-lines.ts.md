# device-lines.ts

## Purpose

What the splat trainer's log says about the device: the browser, the
window, the memory, the graphics card's name and limits, and the battery.

## Public API

- `browserLine(facts)` - from `deviceFacts()` (`src/checks/device-facts.ts`):
  user agent, build of the page, and where the browser says them the model,
  the system and the full version.
- `windowLine(device, inner)` - from the framework's `readBrowserDevice`
  (`utils/perf-device`): window, screen, pixel ratio, `deviceMemory`, cores.
- `graphicsLines(adapter, renderer)` - one line with the names WebGPU
  (`adapter.info`) and WebGL (`renderer`) give the card, and one with the
  limits and features a training run can hit; the first alone without an
  adapter. Phones often name only a family in WebGPU ("adreno-8xx") and the
  exact card in WebGL.
- `batteryText(read)` - "battery 83 %, not charging", or null where
  `navigator.getBattery` is missing, refuses or gives no number.
- `AdapterFacts`, `BatteryFacts` - what is read of the adapter and the
  battery.

## Invariants & assumptions

- Whatever the browser hides reads as "unknown" or is left out, never as a
  number. Nothing throws.
- `deviceMemory` is rounded and capped by the browser; it is not the
  memory that is free.
- No line names a file or a place.

## Example

```ts
log.fact(graphicsLines(await navigator.gpu.requestAdapter(), null)[0]);
```

## Tests

`device-lines.test.ts`: each line with what the browser says and with what
it hides, no adapter, and the battery refused or without a level.
