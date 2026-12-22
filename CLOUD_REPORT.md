# Cloud VM report

## Summary

- **Works as it is:** the frozen install (7 s), the library builds, the unit tests of both packages (161 s and 265 s, no failure), headless WebGL2 in software (SwiftShader), and one dom spec (7 of 7) and one webgl spec (8 of 8) with the package's own Playwright config.
- **Needs a workaround:** Node 26. The VM starts with Node 22.24.0; `nvm install 26` takes about 4 s, and every command must then put that Node first on the PATH.
- **Does not work:** downloading a browser, because the network policy refuses the Playwright download hosts. It is not needed while the repository's Playwright version wants browser build 1243, which is preinstalled. After a Playwright upgrade that wants another build, an `executablePath` to `/opt/pw-browsers/chromium` would be the way to try; that was not tested.
- **Load:** one webgl spec keeps about 2 of the 4 cores busy (load average about 4). About two at once is the estimate, not tested; the fixed ports and the machine slot stand in the way inside one checkout.
- **Refused by a permission check:** no command. The only refusals were network ones (HTTP 403 from the proxy): iojs.org, cdn.playwright.dev, playwright.download.prss.microsoft.com and tiles.mapterhorn.com.
- **Not covered:** the full browser set, the root `pnpm test` cascade, and repeated runs to see whether results are stable.

## 1. Machine

- nproc: 4 (1 thread per core, KVM); CPU model: Intel(R) Xeon(R) Processor @ 2.10GHz
- Memory: 15 GiB total, 15 GiB available at start, no swap
- Disk (`df -h .`): 252G size, 9.4G used, 60G available
- Preinstalled Node: v22.24.0 on the PATH (a Node 24 folder also exists under `/opt/node24`); pnpm: 11.11.0
- Browser: `/opt/pw-browsers/chromium` (link to `chromium-1243/chrome-linux64/chrome`) and `/usr/bin/google-chrome`, both "Google Chrome for Testing 159.0.8154.112"; a headless shell of build 1243 is also there
- CLAUDE_CODE_REMOTE set: yes
- git-lfs: installed (3.8.1); the repository tracks no LFS files, so the checkout holds no pointers (the example recordings are real zip archives)

## 2. Node 26

- `nvm install 26` (after `. /opt/nvm/nvm.sh --no-use`): works, v26.15.1 from nodejs.org in 4.2 s. A failed lookup to iojs.org (HTTP 403 by the network policy) does no harm.
- `npm install node@26` into an empty folder: works too, v26.15.1 in 4.7 s.
- The shell does not keep state between commands, so each command has to put the Node 26 `bin` folder first on the PATH. The preinstalled pnpm 11.11.0 then runs on Node 26. All later steps used the nvm copy.

## 3. Install

- `pnpm install --frozen-lockfile` at the root: works, 7.0 s wall, 707 packages, no tracked file changed.

## 4. Fast tests

- Built first: `build:framework` (7.2 s) and `build:osm` (4.9 s), side by side, both green. The framework's own unit tests ran before any build and needed none.
- GpsPlusSlamJs_AppFramework, `pnpm run test:unit` (with coverage): green, 161.2 s; 7627 passed, 0 failed, 37 skipped.
- GpsPlusSlamJs_TourViewer, `pnpm run test:unit`: green, 264.9 s; 11440 passed, 0 failed, 94 skipped, 15 expected fail, 1 todo (851 files passed, 5 skipped). The short browser checks of steps 5 and 6 ran during its first seconds, so the duration may be slightly high.

## 5. Browser download

- `pnpm exec playwright install chromium` (Playwright 1.63.0) exits 0 in 1.4 s, but downloads nothing: the build it wants (1243) is already in the preinstalled browser folder, which the VM's Playwright settings point to.
- A real download is blocked: cdn.playwright.dev and playwright.download.prss.microsoft.com are refused by the network policy (proxy CONNECT answers HTTP 403). A Playwright version that wants another browser build would therefore need an `executablePath` to the preinstalled browser.
- The folder is labelled build 1243, for which Playwright expects version 153.0.8010.12, but the binary in it reports 159.0.8154.112.
- No temporary config with `executablePath` was needed or tried: Playwright finds the preinstalled browser by itself.

## 6. WebGL

- Headless Chromium 159.0.8154.112 with `--no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader` creates a WebGL2 context in under 1 s.
- Version: `WebGL 2.0 (OpenGL ES 3.0 Chromium)`
- Unmasked renderer: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`, so rendering is in software, without a GPU.

## 7. Browser tests

Both ran through the package's own script and Playwright config, `pnpm run test:e2e <spec> --project=<project> --trace off`, with the preinstalled browser and no config change. The script's builds (`build:framework`, `build:osm`) were already current and were skipped. One run each, so the durations are single samples.

- Project dom, `editor-entry.spec.js`: 7 of 7 passed, 13.1 s by Playwright, 15.8 s wall, 3 workers. Durations by test line:
  - line 26: 3.2 s, passed
  - line 57: 2.9 s, passed
  - line 91: 2.8 s, passed
  - line 109: 2.0 s, passed
  - line 159: 2.4 s, passed
  - line 193: 3.4 s, passed
  - line 221: 1.9 s, passed
  - The page logged "THREE.WebGLRenderer: Error creating WebGL context." several times; no test failed on it.
- Project webgl, `editor3d-add-palette.spec.js`: 8 of 8 passed, 1.3 min by Playwright, 77.5 s wall, 1 worker. Durations by test line:
  - line 50: 7.6 s, passed
  - line 70: 7.4 s, passed
  - line 94: 6.6 s, passed
  - line 116: 5.5 s, passed
  - line 133: 7.5 s, passed
  - line 189: 10.2 s, passed
  - line 210: 13.4 s, passed
  - line 239: 10.9 s, passed
  - The page logged many "Failed to load tile ... TypeError: Failed to fetch" lines for tiles.mapterhorn.com; no test failed on them. The specs' fixture intercepts that host. A direct request from the VM to it is refused by the network policy (HTTP 403), so a spec that needed the real host would not work here.

## 8. Load during the webgl spec

- 1-minute load average: 3.8 to 5.2 on 4 cores, sampled every 5 s over the run. It stood at 4.5 at the start, left over from the dom spec, and settled near 4.
- CPU busy: 47 to 59 percent of the 4 cores once the browser was up, so about 2 to 2.4 cores. Memory: about 1.6 GiB more in use at the peak, with 13.6 GiB still available.
- Would several fit at once? Estimate from this one run, not tested: memory allows many, CPU allows about two before runs slow each other down. More would share too few cores. Two runs in one checkout also collide on the fixed ports 5187 and 5197, and the repository's machine slot queues e2e stages one after the other.
