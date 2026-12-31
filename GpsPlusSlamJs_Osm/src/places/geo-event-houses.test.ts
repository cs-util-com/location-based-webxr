import { describe, expect, it } from "vitest";

import type { GroundAnswer } from "../allocate/spot.js";
import {
  bestPickForTile,
  newGeoEventFor,
  newGeoEventSteps,
} from "./geo-event.js";

/**
 * A street of 100 cells in a row. A search hexagon holds 20 of them. A cell is
 * its number, and its neighbours are the cells beside it.
 */
const LENGTH = 100;
const HEXAGON = 20;
const numberOf = (cell: string) => Number(cell);
const bbox = { south: 0, north: 1, west: 0, east: 1 };

interface Street {
  /** Cells with this heat stand out; all others have 1. */
  readonly warm: Readonly<Record<number, number>>;
  /** Cells whose heat nobody knows yet. */
  readonly unknown?: ReadonlySet<number>;
  readonly ground?: (cell: number) => GroundAnswer | undefined;
  readonly scan?: boolean;
  /** Told when a place has its answer. */
  readonly answered?: () => void;
}

const searchOf = (warm: Street["warm"], unknown?: ReadonlySet<number>) => ({
  globalSeed: 1,
  toCell: ({ lng }: { lng: number }) => String(Math.floor(lng * LENGTH)),
  toLatLng: (cell: string) => ({ lat: 0, lng: numberOf(cell) / LENGTH }),
  heatAt: (cell: string) => {
    const at = numberOf(cell);
    if (unknown?.has(at)) return undefined;
    return at < 0 || at >= LENGTH ? 0 : (warm[at] ?? 1);
  },
  neighbours: (cell: string) => [
    cell,
    String(numberOf(cell) - 1),
    String(numberOf(cell) + 1),
  ],
  steps: LENGTH,
});

function eventIn(
  { warm, unknown, ground, scan = false, answered }: Street,
  eventTime = 0,
) {
  return newGeoEventFor({
    ...searchOf(warm, unknown),
    user: { lat: 0, lng: 0 },
    tiles: [{ bbox }],
    eventTime,
    ...(scan
      ? {
          cellsOfTile: () =>
            Array.from({ length: LENGTH }, (_, cell) => String(cell)),
        }
      : {}),
    ...(ground === undefined
      ? {}
      : {
          houses: {
            ...housesOf(ground),
            ...(answered === undefined ? {} : { answered }),
          },
        }),
  });
}

const housesOf = (ground: (cell: number) => GroundAnswer | undefined) => ({
  groundAt: (cell: string) => ground(numberOf(cell)),
  hexagonOf: (cell: string) => {
    const first = Math.floor(numberOf(cell) / HEXAGON) * HEXAGON;
    return Array.from({ length: HEXAGON }, (_, i) => String(first + i));
  },
});

/** Every quarter hour of a day, so that chance does not decide a test. */
const QUARTERS = Array.from({ length: 96 }, (_, i) => i * 900_000);
const cellsOver = (street: Street) =>
  new Set(
    QUARTERS.flatMap((time) =>
      eventIn(street, time).picks.map(({ cell }) => numberOf(cell)),
    ),
  );

/** Two warm hills. The climb ends on the plateau of one of them. */
const HILLS: Record<number, number> = {};
for (let i = 0; i < 25; i++) {
  HILLS[10 + i] = 2 + i;
  HILLS[60 + i] = 2 + i / 2;
}
const isFirstHill = (cell: number) => cell < 50;

describe.each([
  ["climbing", false],
  ["scanning", true],
])("an event found by %s", (_name, scan) => {
  const street = { warm: HILLS, scan };

  // Why this test matters: the best ground of a town can be the kitchen of a
  // restaurant. The event moves on to the next best place.
  it("is never in a house", () => {
    expect([...cellsOver(street)].some(isFirstHill)).toBe(true);
    const cells = cellsOver({
      ...street,
      ground: (cell) => (isFirstHill(cell) ? "house" : "outside"),
    });
    expect(cells.size).toBeGreaterThan(0);
    expect([...cells].some(isFirstHill)).toBe(false);
  });

  // Why this test matters: a market hall is the last resort of its hexagon. A
  // warm place in front of its door comes first, though it is colder.
  it("uses a usable house only when its hexagon has nothing outside", () => {
    const hall = (doorIsWarm: boolean) =>
      cellsOver({
        warm: { ...HILLS, 21: doorIsWarm ? 30 : 0, 20: 0, 22: 0 },
        scan,
        ground: (cell) =>
          cell === 21 || cell >= 50 ? "outside" : "usableHouse",
      });
    // The top of the first hill, cells 20 to 39, is the hall.
    expect([...hall(false)].some((cell) => cell > 30 && cell < 40)).toBe(true);
    expect([...hall(true)].some((cell) => cell > 30 && cell < 40)).toBe(false);
  });

  // Why this test matters: taking the second best place meanwhile would move
  // the event as soon as the next map tile comes.
  it("has no pick while the best place could be in a house", () => {
    for (const time of QUARTERS) {
      const event = eventIn({ ...street, ground: () => undefined }, time);
      expect(event.picks).toEqual([]);
      expect(event.tilesSearched).toBe(0);
    }
  });

  // Why this test matters: a climb goes around ground it does not know. Ending
  // elsewhere, or in a later batch, it gives this phone another event than one
  // that holds the map there.
  it("has no pick while ground that it looks at is not known", () => {
    const whole = { ...street, ground: () => "outside" as const };
    const events = QUARTERS.map((time) => ({
      partly: eventIn({ ...whole, unknown: new Set([30]) }, time),
      wholly: eventIn(whole, time),
    }));
    const waiting = events.filter(({ partly }) => partly.tilesSearched === 0);
    expect(waiting.length).toBeGreaterThan(0);
    expect(waiting.flatMap(({ partly }) => partly.picks)).toEqual([]);
    for (const { partly, wholly } of events) {
      expect([
        wholly,
        { ...wholly, picks: [], tilesSearched: 0 },
      ]).toContainEqual(partly);
    }
  });

  // Why this test matters: a tile is a download. What an answer was looked for
  // with is not needed any more once the answer is there.
  it("says when a place has its answer, and only then", () => {
    let isWaiting = false;
    const run = (ground: (cell: number) => GroundAnswer | undefined) => {
      isWaiting = false;
      return eventIn({
        ...street,
        ground: (cell) => {
          const answer = ground(cell);
          if (answer === undefined) isWaiting = true;
          return answer;
        },
        answered: () => {
          isWaiting = false;
        },
      });
    };
    // Usable hills with an unknown cell and a warm place outside behind it.
    const known = run((cell) =>
      cell % HEXAGON === 12
        ? undefined
        : cell % HEXAGON === 13
          ? "outside"
          : "usableHouse",
    );
    expect(known.tilesSearched).toBe(1);
    expect(isWaiting).toBe(false);

    const open = run(() => undefined);
    expect(open.tilesSearched).toBe(0);
    expect(isWaiting).toBe(true);
  });

  // Why this test matters: the caller fetches the tiles that were named and not
  // answered. An answer about a house would drop those of the unknown heat, and
  // the caller would wait without knowing for what.
  it("says of no place that it has its answer once heat is unknown", () => {
    let waiting = 0;
    for (const time of QUARTERS) {
      let answers = 0;
      const event = eventIn(
        {
          ...street,
          unknown: new Set([30]),
          ground: () => "outside",
          answered: () => {
            answers += 1;
          },
        },
        time,
      );
      if (event.tilesSearched > 0) continue;
      waiting += 1;
      expect(answers).toBe(0);
    }
    expect(waiting).toBeGreaterThan(0);
  });

  // Why this test matters: an app without houses must not notice any of this.
  it("is the same with no house around as without the question", () => {
    for (const time of QUARTERS) {
      expect(eventIn({ ...street, ground: () => "outside" }, time)).toEqual(
        eventIn(street, time),
      );
    }
  });
});

// Why this test matters: a caller bounds its work by the number of batches.
it("searches no more batches than it is told to", () => {
  // A small hill every 5 cells, so that ten climbs do not reach all of them.
  const warm = Object.fromEntries(
    Array.from({ length: LENGTH / 5 }, (_, i) => [i * 5 + 2, 9]),
  );
  const pickIn = (
    eventTime: number,
    ground: (cell: number) => GroundAnswer,
    batches?: number,
  ) =>
    bestPickForTile({
      ...searchOf(warm),
      bbox,
      eventTime,
      houses: housesOf(ground),
      ...(batches === undefined ? {} : { batches }),
    });
  let later = 0;
  for (const time of QUARTERS) {
    const reached = new Set<number>();
    const isReached = (cell: number): GroundAnswer => {
      reached.add(cell);
      return "house";
    };
    pickIn(time, isReached, 1);
    expect(reached.size).toBeGreaterThan(0);
    // Houses stand on all that the first batch reaches, and nowhere else.
    const ground = (cell: number): GroundAnswer =>
      reached.has(cell) ? "house" : "outside";
    expect(pickIn(time, ground, 1)).toBeUndefined();
    if (pickIn(time, ground) !== undefined) later += 1;
  }
  expect(later).toBeGreaterThan(0);
});

describe("a search in steps", () => {
  // Why this test matters: a caller scores the ground of ten places at once, and
  // answers its other messages between two steps. A step of several batches would
  // keep them waiting, and a rest must not change the event.
  it("rests after each batch and tile, and finds the same event", () => {
    const starts: string[] = [];
    // Only the second tile has ground warm enough for an event.
    const search = {
      ...searchOf(HILLS),
      user: { lat: 0, lng: 0 },
      tiles: [{ bbox: { south: 0, north: 1, west: 2, east: 3 } }, { bbox }],
      eventTime: 0,
    };
    const { toCell } = search;
    const steps = newGeoEventSteps({
      ...search,
      toCell: (at) => {
        starts.push(toCell(at));
        return starts.at(-1) ?? "";
      },
    });

    const perStep: number[] = [];
    let step = steps.next();
    while (step.done !== true) {
      perStep.push(starts.splice(0).length);
      step = steps.next();
    }
    expect(step.value).toEqual(newGeoEventFor(search));
    expect(step.value.picks).toHaveLength(1);
    // Ten batches of the first tile, its end, and one batch of the second.
    expect(perStep).toEqual([...Array<number>(10).fill(10), 0, 10]);
  });
});
