# Cloud VM report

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
