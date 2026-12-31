/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it } from 'vitest';
import { openSettingsGroup, renderSettingsGroups } from './settings-groups';

describe('settings groups', () => {
  let body: HTMLElement;
  const open = () =>
    [...body.querySelectorAll<HTMLElement>('.start-inner')]
      .filter((inner) => !inner.hidden)
      .map((inner) => inner.id);
  beforeEach(() => {
    body = document.createElement('div');
    document.body.replaceChildren(body);
    renderSettingsGroups(body);
  });

  // Why this test matters: nine closed groups are what makes the page calm;
  // the head must tell a screen reader what it opens.
  it('starts closed and opens one group at a time', () => {
    expect(open()).toEqual([]);
    openSettingsGroup(body, 'photos');
    openSettingsGroup(body, 'depth');
    expect(open()).toEqual(['settings-depth']);
    const heads = [...body.querySelectorAll('[data-act^="group:"]')];
    expect(heads).toHaveLength(9);
    for (const head of heads) {
      const id = head.getAttribute('aria-controls');
      expect(head.getAttribute('aria-expanded')).toBe(
        String(id === 'settings-depth')
      );
      expect(body.querySelector(`#${id}`)).not.toBeNull();
    }
    openSettingsGroup(body, null);
    expect(open()).toEqual([]);
  });

  // Why this test matters: a control without a name, or two with one id, is
  // bound to the wrong setting or read out as nothing.
  it('names every control, each id once', () => {
    const controls = [
      ...body.querySelectorAll<HTMLInputElement>('input, select'),
    ];
    expect(controls.length).toBeGreaterThan(30);
    for (const control of controls) {
      expect(control.closest('label')?.textContent).not.toBe('');
    }
    const ids = [...body.querySelectorAll('[id]')].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // Why this test matters: the switch for the error reports is made before
  // this page; a second one would leave the first without effect.
  it('takes the switch for the error reports in', () => {
    const reports = document.createElement('div');
    renderSettingsGroups(body, reports);
    expect(body.querySelector('#settings-data')?.contains(reports)).toBe(true);
  });
});
