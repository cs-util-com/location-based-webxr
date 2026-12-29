# Claude review guidelines — location-based-webxr

Apache-2.0 pnpm workspace of TypeScript/Vite packages: `GpsPlusSlamJs_AppFramework/`
(the shared AR+GPS framework — WebXR session management, Three.js visualization,
sensors, storage, replay, store wiring) plus consumer apps and demos
(`_RecorderApp`, `_AnchorStarter`, `_MinimalExample`, `_QrTrackingDemo`,
`_PhysicsDemo`, `_WayfindingHudDemo`, `_OsmDemo`, `_TourViewer`, `_Landing`).
All of these depend on the
published `gps-plus-slam-js` library, which lives in a separate repository.

## Flag violations of `AGENTS.md`

Read `AGENTS.md` in this repository whole and flag any change that breaks one
of its rules. Weigh these hardest: "stop and explain why" (never weaken a test
to pass), test-first with a why-comment per test, property tests, sidecars and
their exemptions, a reported bug reproduced as a test, search before adding,
app state in the Redux store, validate where data enters, public text, and the Playwright
wait rule.

## Also flag

- **Correctness in geometry, sensors, and XR lifecycle.** Frame/coordinate-system
  mixups, degrees vs radians, WGS84 vs local ENU, quaternion order, and mismatched
  units across a package boundary. XR session state that is not cleaned up on
  `sessionend`, or listeners/animation loops that outlive the session.
- **External data reaching logic unchecked.** Geolocation fixes, WebXR poses,
  device-orientation events, QR payloads, `localStorage`/IndexedDB reads, and URL
  parameters (e.g. `?show=`). Missing handling for `NaN`, absent accuracy fields,
  out-of-order timestamps, or empty arrays.
- **Cross-package breakage.** A change to `gps-plus-slam-app-framework`'s exported
  surface (see its `exports` map) that silently breaks a consumer app, or a new
  subpath export without a matching entry.
- **Async UI without feedback.** A button or switch that awaits I/O (storage write,
  scenario switch, recording stop) with no in-progress state and no final
  confirmation or error surface.

## Only report what use can reach

This limits runtime faults, not violations of `AGENTS.md`. Name who does what to get to
the fault: the steps of a person using the product, a developer calling a published
package entry as documented, or input that a real device, file, link or service delivers.
Say how often you expect it.
A state for which you cannot name such steps is not a finding; leave it out, and do not
suggest a guard, branch or test for it. A fault that loses a user's data, crashes the
page or opens a security hole is reported when any real sequence leads there, however
long. Report code that only serves a state nobody reaches: its fix is deletion.

## Do NOT comment on these

All of the following are already enforced by the root `pnpm test` cascade and CI.
Duplicating them is noise:

- Formatting and code style — Prettier decides.
- Lint rules — ESLint decides.
- Type errors, `strict` violations, or `noUncheckedIndexedAccess` narrowing —
  `tsc --noEmit` (`typecheck` and `typecheck:tests`) decides.
- Unused exports and dead code — knip decides. Import cycles — the cycle check decides.
- CLA signing (a bot handles it) and generated `dist/` output.

## Tone

Be direct and specific. Prefer one concrete inline comment with a suggested fix
over a general observation. Do not restate what the diff does. Do not praise.
State confidence when you are unsure rather than hedging in prose.
