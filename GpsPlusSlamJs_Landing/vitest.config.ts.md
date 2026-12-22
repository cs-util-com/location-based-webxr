# `vitest.config.ts` — unit-test scoping

- **Purpose:** Restricts Vitest to the colocated unit tests (including
  `*.property.test.*`): `src/**/*.test.ts`, `blog-pages/**/*.test.ts` (the
  posts' own pages) and `scripts/**/*.test.mjs` (the build tooling).
- **Why it exists:** the Playwright e2e specs in
  `playwright-tests/*.spec.js` import `@playwright/test`, which throws if
  Vitest tries to collect them. Scoping `include` to these folders keeps the two
  runners separated: unit logic via Vitest (`pnpm run test:unit`),
  browser smoke via Playwright (`pnpm run test:e2e`).
- **Invariants:** all unit tests live next to the code they cover; tests run in the default node environment — modules that touch
  browser APIs take them as injected seams instead of globals (see
  `src/theme.ts`, `src/scene/scene-controller.ts`).
- **Setup:** `setupFiles` lists the workspace's shared fast-check time
  limit (`../scripts/test-timing/fast-check-time-limit.mjs`, see its
  sidecar), so a failing property cannot shrink for hours;
  `src/fast-check-time-limit.test.ts` reads it in this package's run.
- **Tests:** governs every unit test of the package.
