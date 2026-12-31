/**
 * The page "Scenario and notes": choose the place a recording belongs to, or
 * name a new one, and write a note. What is chosen here counts only with
 * "Use this"; Back leaves everything as it was.
 *
 * @see start-page-scenario.ts.md
 */
import {
  selectImportedKnownAnchors,
  setImportedRefPointEntries,
} from '../state/ref-points-slice';
import type { RecorderStore } from '../state/recorder-store';
import {
  notesWritten,
  scenarioAdded,
  selectStartScreen,
  startPageClosed,
} from '../state/start-screen-slice';
import { plural } from './plural';
import { el, pageFrame, say, startRow } from './start-elements';
import { scenarioOf, type StartPageView } from './start-screen';

export interface ScenarioPageDeps {
  readonly store: RecorderStore;
  /** Load an existing scenario with its reference points. */
  readonly useScenario: (name: string) => Promise<void>;
  /** File the next recording under a name no scenario has yet. */
  readonly nameScenario: (name: string) => void;
}

const NEW = '+';

/** Why a new scenario cannot have this name; null when it can. Its name is a
 *  folder's in the browser's storage, which refuses these. */
function nameFault(name: string): string | null {
  if (name === '') return 'The new scenario needs a name.';
  return /[/\\]|^\.\.?$/.test(name)
    ? 'A name cannot have / or \\ in it, or be only a dot or two.'
    : null;
}

export function createScenarioPage(
  root: HTMLElement,
  deps: ScenarioPageDeps
): StartPageView {
  const { store } = deps;
  const frame = pageFrame(root, 'Scenario and notes');
  const choices = el('div');
  choices.setAttribute('role', 'radiogroup');
  choices.setAttribute('aria-label', 'Scenario');
  const name = el('input');
  name.type = 'text';
  name.id = 'start-scenario-name';
  name.placeholder = 'for example, Park loop';
  const nameField = el('label', 'start-set', 'Name');
  nameField.append(name);
  const recover = el('div');
  recover.append(
    startRow({
      mark: 'file',
      name: 'Get reference points back',
      text: 'opens the folder with your older recordings and reads them from the zips',
      act: 'open-folder',
      quiet: true,
      arrow: true,
    })
  );
  const notes = el('textarea');
  notes.id = 'session-notes';
  notes.rows = 2;
  notes.placeholder = 'weather, device';
  const notesField = el(
    'label',
    'start-set',
    'Notes for this recording (optional)'
  );
  notesField.append(notes);
  frame.body.append(
    el(
      'p',
      '',
      'A scenario is a place you visit again. Its recordings share their reference points. Leave it as it is to just record.'
    ),
    choices,
    nameField,
    recover,
    notesField
  );
  frame.go.textContent = 'Use this';

  let chosen = '';
  let drawn = '';

  /** The scenarios on offer: the current one counts also before it has a
   *  recording. */
  const offered = (): string[] => {
    const state = store.getState();
    return [
      ...new Set([...selectStartScreen(state).scenarios, scenarioOf(state)]),
    ].sort();
  };

  function draw(): void {
    const state = store.getState();
    const current = scenarioOf(state);
    const points = selectImportedKnownAnchors(state.refPoints).length;
    const what = JSON.stringify([offered(), chosen, current, points]);
    if (what !== drawn) {
      drawn = what;
      const focused = choices.contains(document.activeElement);
      choices.replaceChildren(
        ...offered().map((one) =>
          startRow({
            name: one,
            text:
              one !== current
                ? ''
                : points === 0
                  ? 'no reference points saved'
                  : plural(points, 'reference point'),
            act: `scenario:${one}`,
            checked: one === chosen,
            quiet: true,
          })
        ),
        startRow({
          name: 'New scenario',
          act: `scenario:${NEW}`,
          checked: chosen === NEW,
          quiet: true,
        })
      );
      if (focused) {
        choices.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
      }
    }
    nameField.hidden = chosen !== NEW;
    recover.hidden = chosen !== current || points > 0;
    const fault = chosen === NEW ? nameFault(name.value.trim()) : null;
    frame.go.disabled = fault !== null;
    say(
      frame.hint,
      fault ?? 'The recording itself is named by its start time.'
    );
  }

  function choose(scenario: string): void {
    chosen = scenario;
    draw();
    if (scenario === NEW) name.focus();
  }

  function use(): void {
    const wanted = chosen === NEW ? name.value.trim() : chosen;
    store.dispatch(notesWritten(notes.value));
    if (offered().includes(wanted)) {
      // Also the one that is shown: its points may not have been read.
      void deps.useScenario(wanted);
    } else {
      store.dispatch(scenarioAdded(wanted));
      deps.nameScenario(wanted);
      // The points of the scenario before are not this one's.
      store.dispatch(setImportedRefPointEntries([]));
    }
    store.dispatch(startPageClosed());
  }

  choices.addEventListener('click', (event) => {
    const row = (event.target as Element).closest<HTMLElement>('[data-act]');
    const act = row?.dataset.act;
    if (act !== undefined) choose(act.slice('scenario:'.length));
  });
  name.addEventListener('input', draw);
  frame.go.addEventListener('click', use);

  return {
    root,
    opened() {
      const state = store.getState();
      chosen = scenarioOf(state);
      name.value = '';
      notes.value = selectStartScreen(state).notes;
      frame.body.scrollTop = 0;
    },
    draw,
  };
}
