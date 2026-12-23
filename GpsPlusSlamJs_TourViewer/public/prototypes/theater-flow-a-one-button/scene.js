// The flow's rules without a page: which event leads from which state to
// which, and the takes of the play with delete and undo.

/** Every transition there is: state, event, the state it leads to. An undo
 *  goes back to where the take was dropped, so it can have two targets. */
export const STEPS = Object.freeze({
  placing: { place: ["choosing"] },
  choosing: { choose: ["ready"], add: ["ready"], back: ["ready"] },
  ready: { record: ["countdown"], characters: ["choosing"], takes: ["takes"], undo: ["reviewing", "recovering"] },
  countdown: { "countdown end": ["recording"], back: ["ready"], interrupt: ["ready"] },
  recording: { stop: ["reviewing"], timeout: ["reviewing"], interrupt: ["recovering"] },
  reviewing: { keep: ["saving"], retake: ["retake"], undo: ["reviewing", "recovering"] },
  saving: { done: ["kept"], failed: ["reviewing"] },
  kept: { characters: ["choosing"], takes: ["takes"] },
  retake: { record: ["countdown"], characters: ["choosing"], takes: ["takes"], undo: ["reviewing"] },
  takes: { use: ["takes"], delete: ["takes"], undo: ["takes"], play: ["playing"], export: ["exporting"], back: ["ready"] },
  playing: { stop: ["takes"], done: ["takes"] },
  exporting: { done: ["exported"], failed: ["takes"] },
  exported: { done: ["ready"] },
  recovering: { recover: ["reviewing"], discard: ["ready"], undo: ["reviewing", "recovering"] },
});

/** The state that `event` leads to; throws on a step the table does not have. */
export function nextState(state, event, wanted) {
  const targets = STEPS[state]?.[event] ?? [];
  const to = wanted ?? targets[0];
  if (!targets.includes(to)) throw new Error(`No step from ${state} by ${event} to ${to}`);
  return to;
}

/**
 * The characters of the play and their takes. One take per character is in
 * the scene: the newest kept, until another is picked.
 * @param {{ id: string, name: string, figure: string }[]} startRoles
 */
export function createScene(startRoles) {
  const roles = [...startRoles];
  const count = {};
  let entries = [];
  let used = {};
  const deletes = []; // what each undo needs, the last delete at the end
  const scene = {
    roles,
    get entries() {
      return entries;
    },
    /** The entry that `undo` would bring back, or null. */
    get deleted() {
      return deletes.at(-1)?.entry ?? null;
    },
    addRole(name, figure) {
      const role = { id: `role-${roles.length + 1}`, name, figure };
      roles.push(role);
      return role;
    },
    of: (role) => entries.filter((e) => e.role === role),
    inScene: (entry) => used[entry.role.id] === entry,
    /** The takes that play, without the one of `except`. */
    playing: (except) => entries.filter((e) => scene.inScene(e) && e.role !== except),
    keep(role, take) {
      count[role.id] = (count[role.id] ?? 0) + 1;
      const entry = { role, take, n: count[role.id] };
      entries = [...entries, entry];
      scene.use(entry);
      return entry;
    },
    /** A choice made after a delete stays when the delete is undone. */
    use(entry) {
      used = { ...used, [entry.role.id]: entry };
      for (const d of deletes) if (d.entry.role === entry.role) d.wasUsed = false;
    },
    remove(entry) {
      const at = entries.indexOf(entry);
      const wasUsed = scene.inScene(entry);
      entries = entries.filter((e) => e !== entry);
      if (wasUsed) used = { ...used, [entry.role.id]: scene.of(entry.role).at(-1) };
      deletes.push({ entry, at, wasUsed });
    },
    undo() {
      if (!deletes.length) return;
      const { entry, at, wasUsed } = deletes.pop();
      entries = entries.toSpliced(at, 0, entry);
      if (wasUsed || !used[entry.role.id]) used = { ...used, [entry.role.id]: entry };
    },
  };
  return scene;
}
