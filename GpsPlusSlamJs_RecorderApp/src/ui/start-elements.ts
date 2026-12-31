/**
 * The building blocks the start screen and its pages share: an element with
 * text, the one kind of row, and the frame of a second-level page. All text
 * goes in as `textContent`.
 *
 * @see start-elements.ts.md
 */
import { startIcon, type StartIcon } from './start-icons';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface RowSpec {
  readonly name: string;
  readonly text?: string;
  /** An icon, a digit, or nothing (a radio's empty ring). */
  readonly mark?: StartIcon | '1' | '2';
  readonly tone?: string;
  /** Makes the row a button; the value lands in `data-act`. */
  readonly act?: string;
  readonly quiet?: boolean;
  readonly arrow?: boolean;
  /** One choice of a radio group. */
  readonly checked?: boolean;
}

function markOf(mark: RowSpec['mark']): Node | string {
  if (mark === undefined) return '';
  return mark === '1' || mark === '2' ? mark : startIcon(mark);
}

/** The one row of every list: a sign, a name and one line. */
export function startRow(spec: RowSpec): HTMLElement {
  const row = el(spec.act === undefined ? 'div' : 'button', 'start-row');
  if (row instanceof HTMLButtonElement) {
    row.type = 'button';
    row.dataset.act = spec.act;
  }
  if (spec.tone) row.classList.add(`is-${spec.tone}`);
  row.classList.toggle('is-quiet', spec.quiet === true);
  if (spec.checked !== undefined) {
    row.classList.add('is-pick');
    row.setAttribute('role', 'radio');
    row.setAttribute('aria-checked', String(spec.checked));
  }
  const dot = el('i', 'start-dot');
  dot.append(markOf(spec.mark));
  const words = el('div');
  words.append(el('b', '', spec.name), el('span', '', spec.text ?? ''));
  row.append(dot, words);
  if (spec.arrow) row.append(startIcon('next', 'start-arrow'));
  return row;
}

/**
 * Show `rows` in `box`. One that differs only in its words stays the element
 * it was: a press under way and the keyboard's focus stay with it.
 */
export function drawRows(box: HTMLElement, rows: readonly HTMLElement[]): void {
  const shape = (row: Element): string => {
    const bare = row.cloneNode(true) as Element;
    bare
      .querySelectorAll('b, span')
      .forEach((words) => words.replaceChildren());
    return bare.outerHTML;
  };
  const before = [...box.children];
  const same =
    before.length === rows.length &&
    rows.every((row, i) => shape(row) === shape(before[i]!));
  if (!same) return box.replaceChildren(...rows);
  rows.forEach((row, i) => {
    const words = row.querySelectorAll('b, span');
    before[i]!.querySelectorAll<HTMLElement>('b, span').forEach((node, n) =>
      say(node, words[n]!.textContent)
    );
  });
}

/** The parts of a second-level page: the same panel, taller, with a way
 *  back at the top and one main action at the bottom. */
export interface PageFrame {
  readonly root: HTMLElement;
  readonly title: HTMLElement;
  readonly body: HTMLElement;
  readonly hint: HTMLElement;
  readonly go: HTMLButtonElement;
}

/** Fill `root` with the frame. The back button carries `data-act="close"`. */
export function pageFrame(root: HTMLElement, title: string): PageFrame {
  root.classList.add('start-panel');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  const head = pageHead(title, `${root.id}-title`);
  root.setAttribute('aria-labelledby', head.title.id);
  const body = el('div', 'start-scroll start-body');
  const hint = el('p', 'start-hint');
  hint.setAttribute('role', 'status');
  const go = el('button', 'start-go');
  go.type = 'button';
  root.replaceChildren(head.root, body, hint, go);
  return { root, title: head.title, body, hint, go };
}

/** A page's head: back, and the title that takes the focus. */
export function pageHead(
  text: string,
  id: string
): { root: HTMLElement; title: HTMLElement } {
  const root = el('div', 'start-head');
  const back = el('button', 'start-back');
  back.type = 'button';
  back.dataset.act = 'close';
  back.setAttribute('aria-label', 'Back');
  back.append(startIcon('back'));
  const title = el('h2', '', text);
  title.id = id;
  title.tabIndex = -1;
  root.append(back, title);
  return { root, title };
}

/** Say `text` only when it changed: a status line is read out again
 *  otherwise. */
export function say(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** Show at a scrolled list's end whether more is below. */
export function fadeEnd(scroll: HTMLElement): void {
  const more = scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop > 6;
  scroll.classList.toggle('has-more', more);
}
