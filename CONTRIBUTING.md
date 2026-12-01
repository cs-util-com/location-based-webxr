# Contributing to Location-Based WebXR

Thank you for your interest in contributing! This document covers the development setup, the pull request process and the architecture. The rules for the code itself are in [`AGENTS.md`](AGENTS.md).

## Development Setup

### Prerequisites

- **Node.js** ≥ 20 and **pnpm** ≥ 10 (enable via `corepack enable`)
- A WebXR-capable browser (or Chrome DevTools WebXR emulation) for E2E testing

### Clone and Install

```bash
git clone https://github.com/cs-util-com/location-based-webxr.git
cd location-based-webxr

# Install all dependencies (pnpm workspaces — installs both packages)
pnpm install
```

### Running Tests

All tests run from the repository root:

```bash
# Every package's gate plus the root checks (format, lint, typecheck, unit, E2E)
pnpm test

# Only the packages your change touches and the packages that depend on them
pnpm run test:changed
```

Which command runs when, and what each one leaves out, is stated once in [the commit gate](AGENTS.md#the-commit-gate).

## Coding Standards

The coding standards (test-first development, sidecar docs, the Redux store for app state, how comments and commit messages are written) live in [`AGENTS.md`](AGENTS.md), the one home of every rule for this repository, for people and coding agents alike. Formatting, linting, type checks, import cycles, dead code and duplicated code are enforced by the gate, so a green `pnpm test` settles them.

## Pull Request Process

1. **Fork** the repository and create a feature branch from `main`.
2. **Follow [`AGENTS.md`](AGENTS.md)**: tests first, sidecar docs updated.
3. **Run the tests** at the root before pushing: `pnpm run test:changed` for your change, or `pnpm test` for everything.
4. **Open a PR** into `main` with a clear description of what and why.
5. **CI runs automatically** and must pass: the root test cascade, with a subset of the browser tests on every PR; adding the `full-ci` label runs all of them.
6. **Address review feedback**: maintainers may request changes.
7. **Merge**: PRs are merged with a normal merge commit, never squashed, so each commit of the branch stays in the history.

### What Makes a Good PR

- Small and focused: one logical change per PR.
- No unrelated changes: keep diffs minimal.

## Architecture Overview

```
┌──────────────────────────────────────────────────┐
│  Your App / RecorderApp                          │
├──────────────────────────────────────────────────┤
│  gps-plus-slam-app-framework   (this repo)       │
│  WebXR · Three.js · Sensors · Storage · Replay   │
├──────────────────────────────────────────────────┤
│  gps-plus-slam-js              (npm, closed-src)  │
│  Alignment algorithms · GPS math · State store   │
└──────────────────────────────────────────────────┘
```

The **core library** (`gps-plus-slam-js`) is closed-source and installed from npm. You do not need the core source code to contribute to this repository — the published npm package provides full TypeScript types and works out of the box.

### Key Directories

| Directory                                     | Contents                                                   |
| --------------------------------------------- | ---------------------------------------------------------- |
| `GpsPlusSlamJs_AppFramework/src/`             | Framework source (AR, sensors, state, visualization, etc.) |
| `GpsPlusSlamJs_RecorderApp/src/`              | Recorder app source (UI components, screens, app logic)    |
| `GpsPlusSlamJs_AppFramework/src/**/*.test.ts` | Framework unit tests                                       |
| `GpsPlusSlamJs_RecorderApp/src/**/*.test.ts`  | Recorder unit tests                                        |
| `GpsPlusSlamJs_RecorderApp/playwright-tests/` | Recorder E2E tests                                         |

## Contributor License Agreement (CLA)

By submitting a pull request, you agree to the terms of the [Contributor License Agreement](CLA.md).

On your first PR, a bot will automatically comment with instructions. To sign, post the following sentence on its own line as a PR comment:

> I have read the CLA Document and I hereby sign the CLA

Your signature is recorded in `signatures/version1/cla.json` on the `cla-signatures` branch and applies to all of your future contributions until the CLA version changes. PRs without a signed CLA cannot be merged.

If you are contributing on behalf of an employer or other legal entity, see [CLA §8 — Corporate Contributors](CLA.md#8-corporate-contributors).

## Getting Help

- **Bug reports** — [open an issue](https://github.com/cs-util-com/location-based-webxr/issues/new?template=bug_report.md)
- **Feature requests** — [open an issue](https://github.com/cs-util-com/location-based-webxr/issues/new?template=feature_request.md)
- **Questions** — check existing issues or open a new one

## License

By contributing, you agree that your contributions will be licensed under the [Apache License 2.0](LICENSE).
