# gps-plus-slam-physics-demo

Physics balls bounce off the **reconstructed occupancy mesh** of a real space:
developer content reacts to the real world. It is the next rung after
[`GpsPlusSlamJs_AnchorStarter`](../GpsPlusSlamJs_AnchorStarter/), and a harness
for test-driven work: record once, iterate on the desktop.

> **Live:** <https://gps.csutil.com/physics/>

## Two modes

The mode screen is **either-or**: a WebXR-capable device shows only **Start
AR**, the desktop shows only the recording loader.

- **AR (on device):** a live WebXR session reconstructs the room from the depth
  stream; tap to shoot a ball from the camera along your aim. Needs Android +
  Chrome.
- **Desktop replay (the developer harness):** load a recorded walk (`.zip`, for
  example from
  [`GpsPlusSlamJs_ExampleRecordings`](../GpsPlusSlamJs_ExampleRecordings/)) and
  replay it. The same occupancy mesh reconstructs from the replayed depth stream
  while you click to shoot balls against it. No phone, no WebXR, deterministic
  world.

Both modes show an always-on **FPS / memory panel** (Stats.js, top-right), so a
developer can watch the framerate and JS heap while the physics runs.

## How it works

- Physics is Rapier. The collider is a **trimesh** rebuilt from the occluder's
  own geometry, so occlusion and physics share one mesh.
- It is built on the framework's `startReplaySession`, `pointer-picking` and the
  live-AR seams (`initAR`, `subscribeReplayOccupancy`).
- A replay starts playing only once the physics is ready, so the mesh is built
  from every depth sample of the recording. Until then the page says it is
  loading; if the physics cannot start, it says so and takes a recording again.
  A failed AR start also shows the reason, and **Start AR** works again.

## Develop

```bash
cd GpsPlusSlamJs_PhysicsDemo
pnpm run dev     # builds the framework, serves on http://localhost:5184
pnpm test        # format + lint + typecheck + unit + e2e
pnpm run test:unit
pnpm run test:e2e
```

- The framework is a workspace dependency consumed from its built `dist/`; the
  scripts run `build:framework` first, so rerun them after changing framework
  source.
- The physics logic is tested headlessly and deterministically with real Rapier.
  The WebXR AR glue has no automated test: verify it with `pnpm dev` on a phone.
