# `styles/unfinished-sheet.css`

## Purpose

The look of the unfinished-zips sheet (`src/ui/unfinished-sheet.ts`), ported from the chosen prototype `public/prototypes/unfinished-zip-1-alert-sheet/`. It is linked from `index.html` after `app.css`.

## Scope

- The prototype's colour variables live on `.uz`, not on `:root`, so nothing else on the page changes.
- Every selector is prefixed with `.uz`, except the four roots:
  - `#unfinished-sheet`, z-index 70;
  - `#unfinished-sheet-backdrop`, z-index 69;
  - `#unfinished-scrim`, z-index 80;
  - `.sheet2` (the dialogs), z-index 81.
- `#unfinished-sheet.hidden` sets `display: none` itself: the id rule's `display: flex` outweighs the utility class `.hidden`. The browser spec "saves a complete zip as a new file" catches a sheet that stays on screen after "Continue to setup".
- The headings set `font-weight: 700` themselves: the app's Tailwind base resets `h1` to `h3` to the body weight, where the prototype had the browser's bold. The loss list sets `list-style: disc` for the same reason.
- The sheet sits above the setup screen (z-index 50) and below the toasts (z-index 100).
- The prototype's three layouts are kept:
  - from 760 by 600 px, the sheet is a centred 640 px panel and the dialog a centred 560 px box;
  - below 520 px of height (phone landscape), the head and foot shrink and the foot actions sit in one row;
  - with reduced motion, nothing animates.
- Keyframes are renamed `uz-rise`, `uz-sheetup` and `uz-stripes`, so they cannot collide with the app's own.

## Left out

The prototype's simulated system UI (file picker, save dialog, permission prompt), its storage meter card and its prototype controls are not ported. The space warning is a single `.notice.n-warn` line.
