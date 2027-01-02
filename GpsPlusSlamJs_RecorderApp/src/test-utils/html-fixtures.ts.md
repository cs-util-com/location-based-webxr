# HTML Fixtures Loader

## Purpose

Loads HTML fragments from `index.html` to ensure tests use the exact same markup as production. This eliminates the duplication problem where test fixtures drift from the actual UI.

## Public API

| Function                  | Parameters  | Returns  | Description                               |
| ------------------------- | ----------- | -------- | ----------------------------------------- |
| `extractElementById`      | `elementId` | `string` | Extract an element's outer HTML by its ID |
| `loadSettingsTestFixture` | -           | `string` | The start screen with its pages           |
| `loadFullIndexHtml`       | -           | `string` | Load full index.html as raw string        |
| `loadAppCss`              | -           | `string` | Load styles/app.css as raw string         |

## Invariants & Assumptions

- `index.html` is located at the project root (two levels up from `src/test-utils/`)
- `styles/app.css` is located at the project root (two levels up from `src/test-utils/`)
- Elements have unique IDs within the document
- HTML parsing is handled by jsdom for robustness (handles comments, scripts, nested tags correctly)
- The loader caches `index.html` content after first read for performance

## Examples

### Extracting Custom Elements

```typescript
import { extractElementById } from '../test-utils/html-fixtures';

// Single element
const modal = extractElementById('setup-modal');
```

### Full Settings Test Fixture

```typescript
import { loadSettingsTestFixture } from '../test-utils/html-fixtures';

beforeEach(() => {
  // `initSettingsModal` then draws the controls into it.
  document.body.innerHTML = loadSettingsTestFixture();
});
```

## Tests

The loader has no tests of its own: a broken loader fails every suite that
consumes it. `html-fixtures.test.ts` uses it to hold the production invariants
of `index.html` and `app.css` (z-index, tap targets, safe-area padding).
