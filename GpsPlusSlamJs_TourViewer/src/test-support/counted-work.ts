/**
 * How much work a piece of code does, counted and not timed: a busy machine
 * changes a time, and never one of these numbers.
 */

type Method = (this: never, ...args: never[]) => unknown;

/** Runs `run` while each call of `of[name]` is told to `note` with what it was
 *  called on, its arguments and what it gave, and with what `before` said of
 *  the first right before the call. */
function watched<T extends object>(
  of: T,
  name: keyof T & string,
  note: (self: never, args: readonly never[], gave: never, was: number) => void,
  run: () => void,
  before: (self: never) => number = () => 0,
): void {
  const was = Object.getOwnPropertyDescriptor(of, name)!;
  const real = was.value as Method;
  const value = function (this: never, ...args: never[]): unknown {
    const from = before(this);
    const gave = real.apply(this, args);
    note(this, args, gave as never, from);
    return gave;
  };
  Object.defineProperty(of, name, { ...was, value });
  try {
    run();
  } finally {
    Object.defineProperty(of, name, was);
  }
}

/** How many characters strings and regular expressions go through while `run`
 *  runs: each search as far as it had to look, each piece that is cut out and
 *  each text that is read as a whole. Each call counts as one more.
 *
 *  Not seen: a loop over `text[i]`, and how often one regular expression goes
 *  back and forth within one call. */
export function charactersRead(run: () => void): number {
  let all = 0;
  const add = (n: number): void => {
    all += n + 1;
  };
  const ways: ((next: () => void) => void)[] = [
    // `replace`, `match`, `test`, `search` and `split` go through this too.
    (next) =>
      watched(
        RegExp.prototype,
        "exec",
        (
          self: RegExp,
          [text]: readonly string[],
          gave: unknown,
          from: number,
        ) => {
          const found = gave as RegExpExecArray | null;
          if (found) add(found.index + found[0].length - from);
          else add(self.sticky ? 0 : Math.max(0, text!.length - from));
        },
        next,
        (self: RegExp) => (self.global || self.sticky ? self.lastIndex : 0),
      ),
    ...(["slice", "substring"] as const).map(
      (name) => (next: () => void) =>
        watched(
          String.prototype,
          name,
          (_self: string, _args: readonly unknown[], gave: string) =>
            add(gave.length),
          next,
        ),
    ),
    ...(["normalize", "toLowerCase", "trim"] as const).map(
      (name) => (next: () => void) =>
        watched(
          String.prototype,
          name,
          (self: string) => add(self.length),
          next,
        ),
    ),
    (next) =>
      watched(
        String.prototype,
        "indexOf",
        (self: string, args: readonly unknown[], gave: number) => {
          const from = Number(args[1] ?? 0);
          add((gave < 0 ? self.length : gave) - from);
        },
        next,
      ),
    (next) =>
      watched(
        String.prototype,
        "lastIndexOf",
        (self: string, _args: readonly unknown[], gave: number) =>
          add(self.length - Math.max(0, gave)),
        next,
      ),
    (next) =>
      watched(
        String.prototype,
        "includes",
        (self: string) => add(self.length),
        next,
      ),
  ];
  ways.reduceRight<() => void>((next, way) => () => way(next), run)();
  return all;
}

/** How often something is looked up in a `Map` while `run` runs. */
export function lookUps(run: () => void): number {
  let all = 0;
  watched(Map.prototype, "get", () => all++, run);
  return all;
}
