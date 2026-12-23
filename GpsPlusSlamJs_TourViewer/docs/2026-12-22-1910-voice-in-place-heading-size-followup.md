# The voice page's heading is small and at the top in the build

Status: open. Filed 2026-12-22.

- `voice-in-place.html` sets its `h1` in the page: 1.9rem, 12vh from the top.
- The built page shows it at 1.1rem and at the top, as `src/checks/step-page.css` sets every `h1`.
  - The build puts the link to the shared stylesheet behind the page's own `<style>`.
  - Both rules are a plain `h1`, so the later one wins.
  - The dev server keeps the order of the source, so the fault shows only in a build or a preview.
- What closes it: a selector that wins in any order, as `ar-gestures.html` does it (`#intro h1`), and a look at the built page.
- Any other page with `step-page.css` and a rule for a bare element in its own `<style>` has the same fault.
