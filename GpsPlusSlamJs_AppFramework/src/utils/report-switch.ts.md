# `report-switch.ts` - the checkbox "Send error reports"

## Purpose

The same checkbox in every app of the site and on the privacy page. It imports
`report-setting.ts` alone.

## Public API

- `mountReportSwitches(doc = document)` - fills every element with the
  attribute `data-report-switch`; the value `with-link` adds the link "What is
  sent" to `/legal/#privacy-reports`, for places with no privacy link beside
  them. Pages call it in their `monitor-start` module.
- `mountReportSwitch(host, { linksPrivacyPage? })` - one switch, appended to
  `host`, for the life of the page.

## Invariants

- It shows the setting as it is, also after a change in another tab, and acts
  at once: no Save.
- When the browser does not keep the choice, a `role="status"` line says so.
- Font and colour are the page's.
- `GpsPlusSlamJs_Landing/src/report-switch.ts` is a copy for the privacy page.
  Change this file first; a repository test holds the copy to it.
- The label's words stand on the privacy page too
  (`tests/repo-config/legal-page.test.js`).

## Example

```html
<p data-report-switch="with-link"></p>
```

## Tests

`report-switch.test.ts`.
