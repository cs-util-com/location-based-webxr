/**
 * The page "About": what the app is for, what reference points are, and the
 * way to the legal notice.
 *
 * @see start-page-about.ts.md
 */
import { el, pageFrame, startRow } from './start-elements';
import type { StartPageView } from './start-screen';

function paragraph(lead: string, text: string): HTMLElement {
  const p = el('p');
  p.append(el('strong', '', lead), ` ${text}`);
  return p;
}

export function createAboutPage(root: HTMLElement): StartPageView {
  const frame = pageFrame(root, 'About');
  // The site's one legal page, which also describes the error reports.
  const legal = el('a', 'start-row is-quiet', '');
  legal.href = '/legal/';
  legal.dataset.testid = 'legal-link';
  legal.append(
    ...startRow({
      mark: 'group',
      name: 'Legal notice and privacy',
      text: 'opens the page of this site',
      arrow: true,
    }).childNodes
  );
  frame.body.append(
    paragraph(
      'What it is for.',
      'Walk around while the phone saves photos, AR positions, GPS and depth together. One walk is one zip.'
    ),
    el(
      'p',
      '',
      'With the zip you can make a Gaussian splat (it holds COLMAP folders), check how exact GPS and tracking are at your places, replay the walk on a desktop, or document a site with photos, point clouds and reference markers.'
    ),
    paragraph(
      'Reference points.',
      'Landmarks you mark while recording, to check the result later. Stand at a known spot and tap "Mark Point".'
    ),
    startRow({
      mark: 'tune',
      name: 'Everything else is in the settings',
      act: 'page:settings',
      quiet: true,
      arrow: true,
    }),
    legal
  );
  frame.hint.hidden = true;
  frame.go.textContent = 'Got it';
  frame.go.dataset.act = 'close';
  return { root, draw: () => {} };
}
