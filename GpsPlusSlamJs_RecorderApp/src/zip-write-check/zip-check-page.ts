/**
 * Puts a view of the zip write check into `zip-write-check.html`.
 *
 * @see zip-check-page.ts.md
 */

import type {
  ViewButton,
  ZipCheckAction,
  ZipCheckView,
} from './zip-check-view';

export interface ZipCheckPage {
  render(view: ZipCheckView): void;
  /** The large button, for the copy feedback. */
  readonly primary: HTMLButtonElement;
  /** Show `text` in a box to copy by hand. */
  showText(text: string): void;
}

export function createZipCheckPage(
  doc: Document,
  onAction: (action: ZipCheckAction) => void
): ZipCheckPage {
  const el = <T extends HTMLElement>(id: string): T => {
    const node = doc.getElementById(id);
    if (node === null) throw new Error(`#${id} is missing in the page`);
    return node as T;
  };
  const main = el('zc-main');
  const round = el('zc-round');
  const headline = el('zc-headline');
  const lines = el('zc-lines');
  const bar = el<HTMLProgressElement>('zc-progress');
  const primary = el<HTMLButtonElement>('zc-primary');
  const secondary = el<HTMLButtonElement>('zc-secondary');
  const text = el<HTMLTextAreaElement>('zc-text');

  const wire = (button: HTMLButtonElement) => {
    let action: ZipCheckAction | null = null;
    button.addEventListener('click', () => {
      if (action === null) return;
      // One tap, one action: the next view enables the button again.
      button.disabled = true;
      onAction(action);
    });
    return (next: ViewButton | null): void => {
      action = next?.action ?? null;
      button.hidden = next === null;
      button.disabled = false;
      button.textContent = next?.label ?? '';
    };
  };
  const setPrimary = wire(primary);
  const setSecondary = wire(secondary);

  return {
    primary,
    render(view) {
      main.dataset.tone = view.tone;
      round.textContent = view.roundLine;
      headline.textContent = view.headline;
      lines.replaceChildren(
        ...view.lines.map((line) => {
          const p = doc.createElement('p');
          p.textContent = line;
          return p;
        })
      );
      bar.hidden = view.progress === null;
      bar.value = view.progress ?? 0;
      setPrimary(view.primary);
      setSecondary(view.secondary);
      text.hidden = true;
    },
    showText(content) {
      text.hidden = false;
      text.value = content;
      text.select();
    },
  };
}
