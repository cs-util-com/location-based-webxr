// Tells when things lie still, by the way they went and not by their speed: a
// ball under others is pushed all the time and yet stays where it is.

interface Spot {
  readonly x: number;
  readonly y: number;
}

export class Rest {
  private from: Spot[] = [];
  private waited = 0;

  /**
   * Still means: for `seconds`, nothing was more than `reach` away from where
   * it was at their start.
   */
  constructor(
    private readonly reach: number,
    private readonly seconds: number,
  ) {}

  /** `dt` seconds later the things are here; true once they lie still. */
  after(dt: number, spots: readonly Spot[]): boolean {
    const near = (from: Spot, i: number): boolean => {
      const { x, y } = spots[i]!;
      return Math.hypot(x - from.x, y - from.y) <= this.reach;
    };
    if (spots.length === this.from.length && this.from.every(near)) {
      this.waited += dt;
    } else {
      this.from = spots.map(({ x, y }) => ({ x, y }));
      this.waited = 0;
    }
    return this.waited >= this.seconds;
  }

  /** Something pushed them: they have to lie still anew. */
  wake(): void {
    this.from = [];
    this.waited = 0;
  }
}
