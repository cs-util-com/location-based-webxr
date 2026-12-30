/**
 * The checkbox "Send error reports", the same in every app of the site.
 *
 * Imports the setting alone, so a page without the error service (the privacy
 * page) can show it. The start page's package keeps a copy for it; a
 * repository test fails when the code of the two differs.
 *
 * @see report-switch.ts.md
 */

import { onReportsChange, reportsAreOn, setReportsOn } from './report-setting';

const LABEL = 'Send error reports';
const NOT_KEPT =
  'Your browser did not keep this choice: it holds only until you leave this page.';

/** Where the privacy page says what a report holds. */
const PRIVACY_HREF = '/legal/#privacy-reports';

export interface ReportSwitchOptions {
  /** Add a link to the privacy page, where none stands beside the switch. */
  readonly linksPrivacyPage?: boolean;
}

/**
 * Appends the switch to `host`. It shows the setting as it is, also after a
 * change in another tab, and acts at once; font and colour are the page's.
 */
export function mountReportSwitch(
  host: HTMLElement,
  { linksPrivacyPage = false }: ReportSwitchOptions = {}
): void {
  const doc = host.ownerDocument;
  const box = doc.createElement('input');
  box.type = 'checkbox';
  const label = doc.createElement('label');
  label.className = 'report-switch';
  label.style.cssText =
    'display:inline-flex;align-items:center;gap:0.5em;cursor:pointer';
  label.append(box, LABEL);
  const status = doc.createElement('span');
  status.setAttribute('role', 'status');

  const show = (): void => {
    box.checked = reportsAreOn();
  };
  box.addEventListener('change', () => {
    status.textContent = setReportsOn(box.checked) ? '' : ` ${NOT_KEPT}`;
  });
  onReportsChange(show);
  show();

  host.append(label);
  if (linksPrivacyPage) {
    const link = doc.createElement('a');
    link.href = PRIVACY_HREF;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'What is sent';
    link.style.marginInlineStart = '0.75em';
    host.append(link);
  }
  host.append(status);
}

/**
 * Mounts a switch into every element of the page with the attribute
 * `data-report-switch`; its value `with-link` adds the link. A page calls it
 * in its `monitor-start` module, so its other code need not know the switch.
 */
export function mountReportSwitches(doc: Document = document): void {
  for (const host of doc.querySelectorAll<HTMLElement>(
    '[data-report-switch]'
  )) {
    mountReportSwitch(host, {
      linksPrivacyPage: host.dataset['reportSwitch'] === 'with-link',
    });
  }
}
