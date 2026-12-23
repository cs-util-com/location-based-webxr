# Setup Guide

This document describes how to set up the GpsPlusSlamJs Recorder App for development.

## Prerequisites

- **Node.js 26 or later** (see `.nvmrc` and the `engines` field)
- **pnpm 11** (the `packageManager` field of the root `package.json` pins the version)
- **Chrome for Android 132 or later** for testing on a device: WebXR, and the save and folder pickers, which exist there since version 132

## Quick Start

```bash
# Clone and navigate to the recorder app
cd GpsPlusSlamJs_RecorderApp

# Install dependencies
pnpm install

# Run the dev server
pnpm run dev

# Run tests
pnpm test
```

## Automated Setup

For a complete setup including Playwright browsers:

```bash
./scripts/setup.sh

# Or with OS-level dependencies (requires sudo)
./scripts/setup.sh --with-deps
```

## Git Hooks

The repository's `.githooks/` folder at its root holds a pre-commit hook that blocks a commit which adds a local `link:` override to the pnpm files. Git reads the path below from the repository root. To enable:

```bash
git config core.hooksPath .githooks
```

## VS Code

Recommended extensions are listed in `.vscode/extensions.json` at the repository root. VS Code should prompt you to install them on first open.

## Testing on Android

1. Connect your Android phone via USB with USB debugging enabled
2. Open `chrome://inspect` in Chrome on your computer
3. Forward port 5173 to your phone
4. Navigate to `http://localhost:5173` on your phone's Chrome
5. Alternatively, use `ngrok` to expose the dev server with HTTPS (required for WebXR in production)

## Troubleshooting

### WebXR not available

- Ensure you're using Chrome on Android
- WebXR requires HTTPS in production (localhost is exempt)
- Check `chrome://flags` for WebXR-related flags

### File System Access API not available

- Requires Chrome Android 132+
- Feature may be behind a flag on older versions

### Playwright tests failing

```bash
# Reinstall Playwright browsers
pnpm exec playwright install chromium

# With OS dependencies
pnpm exec playwright install --with-deps chromium
```
