# ESLint warning ratchet: the config comment names the wrong home - followup

Status: open.

## What is there

- `config/eslint.config.mjs`, the comment above `complexity: ['warn', 10]`,
  says the `--max-warnings` value lives in `package.json` and that "that
  number is the single source of truth, deliberately not repeated here".
- The package's `lint` script only runs `timed-stage.mjs lint`; the budget
  itself is in the lint stage's command in `scripts/test-timing/projects.mjs`.
- So a reader who lowers the ratchet after cutting a function's complexity
  looks in `package.json` first and finds no number there.

## Suggested fix

- Point the comment at the lint stage in `scripts/test-timing/projects.mjs`.
- Check the RecorderApp's ESLint config for the same wording.
