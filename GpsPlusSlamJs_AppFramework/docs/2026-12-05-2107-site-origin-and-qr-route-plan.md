# Site origin and the printed-QR launch route: refactoring plan

Checked against `origin2/main` at `4248e8d03` (2026-12-05). Every file:line below is at that commit.

## 1. The problem

### In plain words

- Every printed tour code carries a URL of the form `https://gps.csutil.com/?qr=<payload>`. A printed code cannot be changed after it is hung on a wall, so three things must stay true forever:
  - `/?qr=` on the live site must reach the tour viewer at `/tour/`.
  - The text the code carries must keep its meaning: the host, and any dictionary byte inside the payload.
  - The apps that read a scanned code must keep recognising that host as "ours".
- Today these duties are spread over hand-written literals in several packages, with no test that spans them, and the one piece that does the forward is an inline script in the landing page.

### Where the forward lives today

- `GpsPlusSlamJs_Landing/index.html:54-71`: an inline head script calls `location.replace("/tour/" + location.search + location.hash)` when the path is `/` and the query has `qr`.
- The site worker never sees that request:
  - `wrangler.toml:22-23` sets `run_worker_first = ["/api/*"]`, so every other path is served from the assets first.
  - `/` matches `dist-site/index.html` (`scripts/build-site.mjs:17-19`), so the worker is invoked only for paths that match no asset (`GpsPlusSlamJs_SiteWorker/src/site-worker.ts:1-11`, `site-worker.ts.md`, "Invariants").
  - `routeRequest` (`site-worker.ts:24-50`) has no `qr` rule; its delegation test (`site-worker.test.ts:33-48`) covers `/` without a query only.
- What tests the forward:
  - One browser test exists: `GpsPlusSlamJs_Landing/playwright-tests/scroll-story.spec.js:123-138` (tagged `@pr`). It runs against the Landing's Vite dev server (`playwright.config.js:70-74`), not the built site and not the worker.
  - It is a browser stage, so the per-commit fast gate (`GATE_SKIP_BROWSER_STAGES=1`) never runs it, and a change to `wrangler.toml`, `scripts/build-site.mjs` or the SiteWorker does not select the Landing package.
  - It does not check that the hash is kept, that the raw query survives byte for byte, or that the built `dist-site/index.html` still contains the script.
  - Nothing on the serving side (the build output, `wrangler.toml`, the worker) is tested for `/?qr=`.
- Neither the Landing `README.md` nor `index.html.md` mentions the forward. A reader of the Landing's spec cannot learn that `/` carries a permanent duty.

### The origin literals are not one value

The production code holds `gps.csutil.com` in these places. They fall into four roles with different change rules, plus comments that hold no value:

- **Where the live site is served** (may change if the site moves):
  - `GpsPlusSlamJs_AppFramework/src/utils/error-report-environment.ts:17-20` `PRODUCTION_HOSTS`: two hosts on purpose, the custom domain and `gps-plus-slam.csutil.workers.dev`, which serves the same live deployment. Branch previews (`<label>-gps-plus-slam.csutil.workers.dev`) are deliberately not in it.
  - `GpsPlusSlamJs_TourViewer/src/drive-proxy-url.ts:32-33` `PRODUCTION_DRIVE_PROXY_URL`: the absolute proxy URL, used only on dev hosts; deployments use the relative `/api/drive-proxy` (`drive-proxy-url.ts:36,61-65`).
  - `GpsPlusSlamJs_RecorderApp/src/qr/wire-qr-recording.ts:90` `DRIVE_PROXY_BASE_URL`: the same absolute URL, used on every host (see the defect below).
  - `GpsPlusSlamJs_OsmTiles/src/routes.ts:125-131` `isAllowedFillOrigin`: the site origin, plus any `*.csutil.workers.dev` origin and localhost. A separate Worker, deployed by hand (`GpsPlusSlamJs_OsmTiles/package.json` `deploy`), with no dependency on the framework.
  - Landing copies that cannot import code: `index.html:26,27,31` (`og:url`, `og:image`, `twitter:image`), `public/robots.txt:9`, `scripts/blog/build-blog.mjs:48` and `scripts/marketing/drip.mjs:36` (`DEFAULT_ORIGIN`).
- **What new codes print** (frozen: a change alters the identity of every new code):
  - `GpsPlusSlamJs_AppFramework/src/utils/qr-payload/qr-print-plan.ts:42` `DEFAULT_QR_LAUNCH_BASE_URL`.
  - A code's identity is the hash of its exact printed text (`qr-code-id.ts:1-14,44-54`), and the tour viewer's print panel re-plans the codes of an existing tour with this base to match them to their measured level files (`GpsPlusSlamJs_TourViewer/src/print-panel.ts:603-612`). A changed base therefore also stops existing tours from matching their own codes.
- **Which scanned codes are ours** (grow-only: a host once printed stays forever):
  - `GpsPlusSlamJs_RecorderApp/src/qr/qr-launch-hosts.ts:13-16` `QR_LAUNCH_HOSTS`: `gps.csutil.com` plus `localhost`. It gates fetching and minting (`wire-qr-recording.ts:242`, `recording/zip-contributors.ts:67`).
- **A frozen wire-format token** (never changes, even if the site moves):
  - `GpsPlusSlamJs_AppFramework/src/utils/qr-payload/codec-dictionary.ts:33`: byte `0x02` stands for `https://gps.csutil.com/` inside dictionary-encoded payloads. The file's own header (`codec-dictionary.ts:8-11,26-29`) says the byte assignments are frozen once a code is printed.
  - Its tests are round trips only (`codec-dictionary.test.ts:19-93`): no test pins what `0x02` decodes to.
- **Comments only, no value:** `qr-launch-url.ts:193`, `qr-code-origin.ts:27`, `GpsPlusSlamJs_SiteWorker/src/drive-proxy.ts:137`, `GpsPlusSlamJs_TourViewer/src/wizard.ts:196`.
- **Test support, not a site dependency:** `GpsPlusSlamJs_TourViewer/src/test-support/qr-hold-scenario.ts:56` (a scenario's code text; goldens depend on it). Test fixtures spell printed text literally on purpose and stay as they are.

### A defect found while reading

- `GpsPlusSlamJs_RecorderApp/src/qr/wire-qr-recording.ts:88-90,244` passes the absolute production proxy URL to the QR level source on every host.
- On a branch preview that is a cross-origin request to production, which the proxy's dev-only CORS allowlist (`GpsPlusSlamJs_SiteWorker/src/drive-proxy.ts:63-70`) refuses. So the Recorder cannot fetch a Drive-hosted QR level on any preview.
- The Tour Viewer had the same failure and fixed it with `driveProxyBaseUrl` (`drive-proxy-url.ts:1-28`). The fix stayed in one app: the "one implementation" rule's failure mode exactly.
- No gate could have caught it: no test spans the Recorder's configuration and the worker's allowlist. Milestone 3 fixes it, test first.

### Changes that break printed codes or one app while every gate stays green

- **Deriving the dictionary token from a site constant.** Replace `codec-dictionary.ts:33`'s literal with a shared origin constant, then move the site.
  - Every round-trip test stays green, because encode and decode use the same new table.
  - Every printed dictionary-form code whose payload contained `0x02` now decodes to a URL on the new host.
- **Moving the forward into the worker without the routing change.** Add a `/?qr=` rule to `routeRequest` with a unit test, and delete the Landing script.
  - The unit test passes: it calls `routeRequest` directly.
  - In production `/` is an asset, the worker is never invoked for it, and every printed code lands on the landing page and stays there.
- **Changing the printed host in the framework.** Edit `DEFAULT_QR_LAUNCH_BASE_URL` and its tests (`qr-print-plan.test.ts:47,97`).
  - The framework gate is green.
  - The Recorder's `QR_LAUNCH_HOSTS` does not follow, so the Recorder silently ignores every newly printed code: it neither fetches its level nor mints it.
  - The print panel stops matching existing tours to their measured codes.
- **A serving-layer change the dev-server test cannot see.** A site-wide security header that blocks inline scripts, or a Landing build step that rewrites the head, removes the forward from `dist-site/index.html`. The Playwright test runs against the dev server, so it stays green.

## 2. The target

### One origin module in the framework

- New file `GpsPlusSlamJs_AppFramework/src/utils/site-origin.ts` with sidecar and tests. It is reached through the existing `./utils/*` export (`GpsPlusSlamJs_AppFramework/package.json` `exports`). It holds named values, one per role, each with its change rule in its doc comment:
  - `SITE_ORIGIN = 'https://gps.csutil.com'`: where the live site is served. No trailing slash.
  - `PRODUCTION_HOSTS`: the host of `SITE_ORIGIN` plus `gps-plus-slam.csutil.workers.dev`. Moved from `error-report-environment.ts`, which re-exports it so its deep path keeps working.
  - `PRINTED_LAUNCH_BASE_URL = 'https://gps.csutil.com/'`: what new codes print. A literal, not derived from `SITE_ORIGIN`, so that moving the site is never a silent change of code identity. A test pins the exact string, and its comment explains why.
  - `QR_LAUNCH_HOSTS`: grow-only. The host of every base ever printed, plus `localhost` for development. A test asserts that it contains the frozen historical set and the host of `PRINTED_LAUNCH_BASE_URL`.
- New file `GpsPlusSlamJs_AppFramework/src/utils/drive-proxy-url.ts`: `driveProxyBaseUrl(hostname)` and `PRODUCTION_DRIVE_PROXY_URL`, moved from the Tour Viewer. `PRODUCTION_DRIVE_PROXY_URL` is derived as `` `${SITE_ORIGIN}/api/drive-proxy` ``.
- These stay where they are:
  - `qr-print-plan.ts` keeps `DEFAULT_QR_LAUNCH_BASE_URL` as an alias of `PRINTED_LAUNCH_BASE_URL`: it is a public deep-path export.
  - `codec-dictionary.ts:33` keeps its literal. Its comment says it is a wire-format token, not the site origin, and a new golden test pins all 23 v1 byte assignments.

### Copies that cannot import the module

- These keep a literal, held by one root guard `tests/repo-config/site-origin-copies.test.js`. It follows the existing pattern of `tests/repo-config/osm-tiles-host-copy.test.js` and `qr-quiet-zone-copies.test.js`.
  - OsmTiles: `routes.ts` gets a named `SITE_ORIGIN` constant used by `isAllowedFillOrigin`.
  - Landing: the three meta tags, `robots.txt` and the two `DEFAULT_ORIGIN` constants.
- The guard also discovers, rather than lists, any other `gps.csutil.com` literal in production source outside an allowlist: the module itself, the frozen dictionary token, comments, legal prose and test files. A new hand copy then fails the root gate.

### The SiteWorker needs no origin

- `drive-proxy.ts:137` is a comment. A forward, if the worker ever does it, is a relative `Location`. No `wrangler.toml` var is needed for the SiteWorker.

### The `/?qr=` forward: one contract, tested where it is served

- One contract module, `scripts/qr-launch-forward-contract.mjs`, with sidecar. It is a root script, which the Landing tests may import as they already import `../../scripts/e2e/tier.mjs`. It exports:
  - `QR_FORWARD_CASES`, the case table:
    - `/?qr=X` goes to `/tour/?qr=X`, with the raw query kept byte for byte (`~`, `%2F`, `+` and `&n=2` unchanged).
    - The hash is kept.
    - `/?qr=` with an empty value still forwards, as the script does today with `has("qr")`.
    - `/` without `qr` stays.
    - `/tour/?qr=X`, `/legal/?qr=X` and `/?QR=X` stay.
  - `runInlineForward(scriptText, href)`: executes a classic inline script in `node:vm` with a fake `location` and returns the `replace` target or `null`.
- The Landing script gets an `id="qr-launch-forward"` so tests find it without parsing guesses.
- Three executors of the one table:
  - A Landing unit test runs it against the source `index.html`, in the fast gate.
  - A deploy check in `scripts/build-site.mjs` runs it against the built `dist-site/index.html`, so a deploy that lost the forward fails before it goes live. This is the precedent of `scripts/splat-csp-deploy.mjs`.
  - A SiteWorker test runs it if the edge route of milestone 5 is built.

### The SiteWorker edge route (milestone 5, dropped)

- `GpsPlusSlamJs_SiteWorker/src/qr-launch-forward.ts`: `qrLaunchForward(request): Response | null`.
  - It applies to GET and HEAD with pathname exactly `/` and `searchParams.has("qr")`.
  - It answers `302` with `Location: /tour/` plus the raw `url.search`, and `cache-control: no-store`.
  - Not `301`: browsers keep a `301` indefinitely, and a printed code must stay re-routable.
  - The hash never reaches a server. The browser carries it over a redirect whose `Location` has none (RFC 9110, 10.2.2), so the test asserts that the `Location` has no fragment, not that it "keeps the hash".
  - `routeRequest` calls it before the `/api/` rules.
- `wrangler.toml` `run_worker_first = ["/api/*", "/"]`, or the route is unreachable (see section 1).
- Its unit test runs `QR_FORWARD_CASES` through `routeRequest` and asserts that `ASSETS.fetch` is not called for a forwarded case and is called, with the same request, for every other one.
- The cost decides whether to build it. Cloudflare serves asset requests free and without limit, but a path in `run_worker_first` always invokes the Worker. On the free plan, once the daily request limit is used up, such paths answer `429` instead of falling back to the assets (Cloudflare docs, "Billing and limitations" of Workers static assets).
  - The Drive proxy's abuse posture is "bounded by the free tier's request cap" (`drive-proxy.ts:9-12`). With `/` in `run_worker_first`, a burst against the proxy would also take down every printed code and the landing page. Today it cannot.

### What Landing keeps

- **Without milestone 5 (chosen):** the Landing script stays the one implementation, tested in the fast gate and at deploy. Its comment drops the private references (`index.html:55-60`) and states the duty in public terms. Landing `README.md` and `index.html.md` gain a section "Permanent duty: the `?qr=` forward".
- **With milestone 5:** the script stays unchanged as the fallback. It still serves the Landing dev server and every e2e run, and it catches a later edit that drops `/` from `run_worker_first`. Both executors run the same case table, so the two cannot drift. It is never removed: it costs six lines and guards a permanent duty.

## 3. Milestones

Each is one pull request, far below 100 files. The order keeps `/?qr=` working at every merge, because nothing before milestone 5 touches how `/` is served, and milestone 5 keeps the Landing script.

### Milestone 1: pin what printed codes depend on (tests, no behaviour change)

- **What it changes** (about 10 files):
  - `scripts/qr-launch-forward-contract.mjs`, with sidecar and its own unit test.
  - A Landing unit test of the source script.
  - `scripts/qr-forward-deploy.mjs`, with sidecar and test, called from `build-site.mjs`, with a `build-site-wiring.test.js` assertion that it is called.
  - `id="qr-launch-forward"` on the script, with its comment rewritten in public terms.
  - A golden test of the dictionary v1 table: a fixed base64url blob with `0x02` decodes to `https://gps.csutil.com/...`, and all 23 pairs are pinned.
  - A SiteWorker test that `/?qr=X` reaches `ASSETS.fetch` as the same request object, which pins today's routing.
  - Landing `README.md` and `index.html.md`.
- **Test-first hypothesis:**
  - The shipped script forwards exactly the case table.
  - A change to the `0x02` assignment or to the built `index.html` fails a gate.
  - These tests characterise code that already works, so each is seen red by a local mutation before commit: drop `+ location.hash`, change the pathname guard, change `0x02`'s string, and strip the script from a copy of the built HTML. Each must fail for the stated reason; then the mutation is reverted.
- **Risk:** none to printed codes, since nothing served changes.
  - The deploy check could fail a deploy falsely if Vite rewrites the inline script; the check reports what it found, and the first preview build shows it.
  - `id` on a classic inline script is inert.
- **Rollout:** merge any time. The first production deploy after merge runs the deploy check for real.

### Milestone 2: the origin module in the framework

- **What it changes** (about 10 files):
  - `utils/site-origin.ts`, with sidecar, unit and property tests.
  - `error-report-environment.ts`: imports and re-exports `PRODUCTION_HOSTS`.
  - `qr-print-plan.ts`: `DEFAULT_QR_LAUNCH_BASE_URL` becomes the alias.
  - The `codec-dictionary.ts` comment.
  - The sidecars of the touched files.
  - The framework `CHANGELOG.md` and a minor version bump (additive exports only).
- **Test-first hypothesis:** the values hold their roles.
  - `PRINTED_LAUNCH_BASE_URL` is exactly `https://gps.csutil.com/` with path `/`.
  - `QR_LAUNCH_HOSTS` contains the frozen set and the printed host.
  - `PRODUCTION_HOSTS` contains the host of `SITE_ORIGIN` and no preview pattern.
  - `DEFAULT_QR_LAUNCH_BASE_URL === PRINTED_LAUNCH_BASE_URL`.
  - The existing `error-report-environment` and `qr-print-plan` tests stay green unchanged, which shows the move is behaviour-neutral.
- **Risk:** low. Every value equals today's literal, and no printed string changes.
  - The qr-size oracle fixtures and the TourViewer goldens pin printed text, so an accidental change of the printed base would fail them.
- **Rollout:** merge any time. Consumers outside the repo see two new deep paths and nothing removed.

### Milestone 3: the apps use the module, and the Recorder preview defect is fixed

- **What it changes** (about 14 files):
  - `utils/drive-proxy-url.ts`, moved from TourViewer with its test and sidecar.
  - TourViewer: `drive-proxy-url.ts` and its test and sidecar deleted, and imports changed in `main.ts`, `editor/edit-main.ts` and `editor/editor-link.ts` (plus sidecar).
  - RecorderApp: `qr-launch-hosts.ts` and its sidecar deleted, imports changed in `wire-qr-recording.ts` and `recording/zip-contributors.ts`, and `wire-qr-recording.ts` uses `driveProxyBaseUrl(location.hostname)`.
- **Test-first hypothesis:**
  - On a preview host the Recorder configures its level source with the relative `/api/drive-proxy`; on a dev host, with the absolute URL. Red today.
  - The Recorder's allowed hosts are the framework's `QR_LAUNCH_HOSTS`.
- **Risk:**
  - Recorder on production: unchanged, since the relative path is same-origin there.
  - Recorder on previews: fixed.
  - Recorder on dev hosts: unchanged.
  - Printed codes: no printed string or accepted host changes.
- **Rollout:** after milestone 2. A phone check on the branch preview opens a Drive-hosted QR level in the Recorder.

### Milestone 4: the root guard for copies that cannot import

- **What it changes** (about 6 files):
  - `tests/repo-config/site-origin-copies.test.js`.
  - OsmTiles `routes.ts`: a named `SITE_ORIGIN` constant in `isAllowedFillOrigin`, with its sidecar and test using it.
  - The Landing blog scripts, if the guard needs a recognisable declaration.
- **Test-first hypothesis:** every hand copy equals the framework's `SITE_ORIGIN`, and any undeclared `gps.csutil.com` literal in production source fails.
  - Seen red by adding a stray literal to a scratch production file and by changing one meta tag; both reverted.
- **Risk:** none to serving.
  - The OsmTiles change is a rename inside the same comparison. It ships with the next manual `wrangler deploy` of OsmTiles, which this plan does not trigger.
- **Rollout:** any time after milestone 2.

### Milestone 5 (dropped): the SiteWorker edge route

- **Gate:** not built. Printed codes must not share the worker's request budget, so the forward stays in the Landing script, tested where it is served by milestone 1; the section stays as the record of the option and why it was dropped.
- **What it changes** (about 7 files):
  - `qr-launch-forward.ts`, with sidecar and test.
  - `site-worker.ts`, with sidecar and test.
  - `wrangler.toml` and `wrangler.toml.md`.
  - SiteWorker `README.md`.
- **Test-first hypothesis:**
  - `routeRequest` answers every forwarding case of `QR_FORWARD_CASES` with `302` and the expected relative `Location`, and passes every other case to the assets unchanged.
  - A root guard asserts that `wrangler.toml`'s `run_worker_first` contains `/` whenever `site-worker.ts` contains the forward. That catches the "green unit test, unreachable route" break of section 1.
- **Risk:** the highest of the plan, because it changes how every printed code is first answered.
  - The `429` exposure described in section 2.
  - The Cloudflare docs do not say whether the pattern `/` matches the root only. A preview probe settles it.
  - The worker and the routing change deploy as one version, so there is no window with one and not the other.
- **Rollout:**
  1. Open the PR. Its preview runs the probe matrix:
     - `curl -sI '<preview>/?qr=x&n=2'`: `302`, `Location: /tour/?qr=x&n=2`.
     - `curl -sI '<preview>/'`: `200`, the landing page.
     - `<preview>/tour/?qr=x`: `200`.
     - `<preview>/api/drive-proxy`: the proxy's own `400`.
     - A phone scan of a printed test code that carries a hash-free dictionary payload.
  2. Merge. A merge into `main` deploys production.
  3. Repeat the matrix on production within minutes.
  4. Rollback is a revert; the Landing script keeps forwarding throughout.

## 4. What consumers see

- **Visitors scanning printed codes:** nothing changes in milestones 1 to 4. With milestone 5, the first response is a redirect instead of the landing HTML, so the viewer opens slightly sooner, and the address bar ends at `/tour/?qr=...` as it does today.
- **Recorder users on branch previews:** Drive-hosted QR levels load, where today they fail with a refused request.
- **Framework consumers (npm):**
  - Two new deep paths: `gps-plus-slam-app-framework/utils/site-origin` and `/utils/drive-proxy-url`.
  - `PRODUCTION_HOSTS` and `DEFAULT_QR_LAUNCH_BASE_URL` stay exported where they are.
  - A minor version, nothing removed.
- **Developers in this repo:**
  - One file says where the site lives, what codes print and which hosts are ours, each with its change rule.
  - A new hand copy fails the root gate.
  - A change that loses the forward fails the fast gate (source) or the deploy (built page).

## 5. Alternatives considered

- **Only add a test of the Landing redirect.**
  - For: the forward works today and has run since printing began. A test at the source, plus a deploy check on the built page, closes the real gap (no fast-gate or serving-side coverage) at the lowest risk. The Landing is static, free and never rate-limited.
  - Against: it leaves the origin literals scattered, the dictionary token unpinned and the Recorder defect in place.
  - Verdict: this is milestone 1, kept as the forward's primary home. It is not the whole plan, because the other breaks of section 1 are not about the forward.
- **Move the forward into the SiteWorker and delete the Landing script.**
  - For: a pure function with a fast unit test, independent of the landing page's content, and one fewer HTML download per scan.
  - Against: it needs `/` in `run_worker_first`, which puts printed codes behind the worker's request budget (`429` on the free plan when the budget is spent). Deleting the script removes the only fallback, and the hash can no longer be handled explicitly.
  - Verdict: rejected as stated. The edge route survives only as the conditional milestone 5, with the script kept.
- **A Cloudflare `_redirects` rule.**
  - For: it lives in the repo and runs on the free asset path.
  - Against: `_redirects` cannot match on query parameters (Cloudflare docs, static assets redirects), so it cannot tell `/?qr=X` from `/`.
  - Verdict: rejected.
- **A zone Redirect Rule in the Cloudflare dashboard.**
  - For: it can match the query, runs before the worker and costs no worker request.
  - Against: it lives outside the repo, no test or review sees it, and it does not exist on `*.workers.dev` previews, so no preview can show it working.
  - Verdict: rejected.
- **Feed the origin to OsmTiles and the SiteWorker through `wrangler.toml` vars.**
  - For: configuration instead of code.
  - Against: the SiteWorker needs no origin at all. For OsmTiles a var is a fourth copy in a TOML no test reads. An unset or mistyped var silently closes the fill endpoint to the app. OsmTiles is deployed by hand, so the var and the code can be out of step for days.
  - Verdict: rejected. A named constant plus the root guard holds the copy instead.
- **Derive every value, the dictionary token and the printed base included, from one `SITE_ORIGIN`.**
  - For: one literal in the repo.
  - Against: it ties permanent artefacts to a value that may change. It is the first break listed in section 1.
  - Verdict: rejected. One module, separate named values, separate change rules.

## 6. Open questions for the reviewer

- **Is the account on Workers Free or Paid?** It decides milestone 5. Answered: milestone 5 is not built, on either Workers plan. Printed codes must not share the request budget of the Drive proxy, so the Landing script stays the one implementation of the forward, tested by milestone 1.
  - Paid removes the `429` exposure.
  - Free makes milestone 5 a trade of availability for structure. The recommendation is then to drop it.
- **Should `QR_LAUNCH_HOSTS` also accept `gps-plus-slam.csutil.workers.dev`?** No code was printed with it, as far as the code shows (every printer uses the default base), but a hand-made code could have been. The grow-only rule makes adding it cheap and removing it later impossible.
- **Where should the contract module live?** A root `scripts/` module imported by the Landing tests follows existing practice. A change there does not select the Landing package in the fast gate, but the root cascade runs it in CI. Is that coverage enough, or should the table live in the Landing package?
- **Should the root guard's discovery scan cover comments and prose?** The proposal excludes them, so a stale comment can name an old host.
- **Should the Tour Viewer's `isDevHost` and the worker's `DEV_ORIGIN` be held together by the same guard?** `drive-proxy-url.ts:24-28` says they are kept side by side by hand. The proposal leaves them out of scope as a follow-up.

## 7. Size estimate

- Milestone 1: about 10 files, about 350 lines, mostly tests and sidecars.
- Milestone 2: about 10 files, about 250 lines.
- Milestone 3: about 14 files; about 150 lines added and about 150 removed (net near zero).
- Milestone 4: about 6 files, about 150 lines.
- Milestone 5 (dropped): about 7 files, about 250 lines, plus the preview probe.
- Total: 4 pull requests (milestone 5 dropped), about 40 to 47 files, about 1 000 to 1 250 lines including tests and sidecars. No migration and no change to any printed string.

## Related plans

Four plans that each remove one coupling between packages or folders, written together:

- [AppFramework runtime core: one direction between `ar/`, `state/`, `visualization/` and `composition/`](2026-12-05-2107-framework-runtime-core-layering-plan.md)
- [Recording format: one owner for the action stream and its time - plan](2026-12-05-2107-recording-format-owner-plan.md)
- [Design system labs: import other packages by name, and check every lab import](../../GpsPlusSlamJs_DesignSystem/docs/2026-12-05-2107-design-system-labs-public-imports-plan.md)
- [Recorder review step, and the editor blocks it needs: the plan that builds on these four](../../GpsPlusSlamJs_EditorKit/docs/2026-12-06-0752-recorder-review-editor-blocks-plan.md)
