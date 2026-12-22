# Cloud VM report

## 1. Machine

- nproc: 4 (1 thread per core, KVM); CPU model: Intel(R) Xeon(R) Processor @ 2.10GHz
- Memory: 15 GiB total, 15 GiB available at start, no swap
- Disk (`df -h .`): 252G size, 9.4G used, 60G available
- Preinstalled Node: v22.24.0 on the PATH (a Node 24 folder also exists under `/opt/node24`); pnpm: 11.11.0
- Browser: `/opt/pw-browsers/chromium` (link to `chromium-1243/chrome-linux64/chrome`) and `/usr/bin/google-chrome`, both "Google Chrome for Testing 159.0.8154.112"; a headless shell of build 1243 is also there
- CLAUDE_CODE_REMOTE set: yes
- git-lfs: installed (3.8.1); the repository tracks no LFS files, so the checkout holds no pointers (the example recordings are real zip archives)
