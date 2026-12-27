// The play as data: takes per section and character, numbered as on a film
// slate. A number is never given twice, and a take is never thrown away: a
// dropped or deleted one is only struck out, so it can always come back.

export const SECTIONS = [1, 2, 3];

export function createBoard() {
  const slots = new Map();
  const slot = (section, role) => {
    const key = `${section} ${role}`;
    if (!slots.has(key)) slots.set(key, { section, role, entries: [], best: null });
    return slots.get(key);
  };
  const alive = (s) => s.entries.filter((e) => !e.struck);
  const entry = (s, number) => {
    const found = s.entries.find((e) => e.number === number);
    if (!found) throw new Error(`No take ${number} of ${s.role} in scene ${s.section}`);
    return found;
  };
  const use = (s, number) => {
    s.best = number;
    // A choice made since a deletion outlives the undo of that deletion.
    for (const e of s.entries) e.wasBest = false;
  };

  const board = {
    /** Every take, struck ones too, as `{ number, take, struck }`. */
    list: (section, role) => slot(section, role).entries,
    nextNumber: (section, role) => slot(section, role).entries.length + 1,
    /** The number of the take that is used, or null. */
    best: (section, role) => slot(section, role).best,
    /** Adds a take. A kept one is used from then on. */
    add(section, role, take, { struck = false } = {}) {
      const s = slot(section, role);
      const number = s.entries.length + 1;
      s.entries.push({ number, take, struck, wasBest: false });
      if (!struck) use(s, number);
      return number;
    },
    use(section, role, number) {
      const s = slot(section, role);
      if (entry(s, number).struck) throw new Error("A struck take cannot be used");
      use(s, number);
    },
    /** Strikes a take out; the newest one left is used in its place. */
    remove(section, role, number) {
      const s = slot(section, role);
      const e = entry(s, number);
      e.struck = true;
      e.wasBest = s.best === number;
      if (e.wasBest) s.best = alive(s).at(-1)?.number ?? null;
    },
    /** Brings a struck take back, as the used one if it was that before. */
    restore(section, role, number) {
      const s = slot(section, role);
      const e = entry(s, number);
      e.struck = false;
      if (e.wasBest || s.best === null) use(s, number);
    },
    /** The takes used in a section, `{ role, number, take }`, without `except`. */
    cut: (section, except) =>
      [...slots.values()]
        .filter((s) => s.section === section && s.role !== except && s.best !== null)
        .map((s) => ({ role: s.role, number: s.best, take: entry(s, s.best).take })),
    sectionLength: (section) => Math.max(0, ...board.cut(section).map((c) => c.take.lengthS)),
    /** Who has at least one take that is not struck. */
    roles: () => [...new Set([...slots.values()].filter((s) => alive(s).length > 0).map((s) => s.role))],
    /** The sections one after the other: each used take at its time in the
     *  play, with `untilS`, the end of its section. */
    play() {
      let lengthS = 0;
      const takes = SECTIONS.flatMap((section) => {
        const startS = lengthS;
        lengthS += board.sectionLength(section);
        return board.cut(section).map(({ take }) => ({ ...take, section, startS, untilS: lengthS }));
      });
      return { takes, lengthS };
    },
  };
  return board;
}
