// The QR code of the page: a real one that opens the tour maker.

/** What the code says. */
export const CODE_LINK = "https://gps.csutil.com/tour/";

/** The dark modules, row by row. The tests compare them with an encoder. */
export const QR: readonly string[] = [
  "#######.####..#...#######",
  "#.....#....###..#.#.....#",
  "#.###.#..#.#.#.##.#.###.#",
  "#.###.#...#######.#.###.#",
  "#.###.#...#####.#.#.###.#",
  "#.....#..#.#.##.#.#.....#",
  "#######.#.#.#.#.#.#######",
  "........##.#.##.#........",
  "##.##.#..#.##.##..#.....#",
  "#...#.....###.##.#.#####.",
  "..#...##.#.#########.#..#",
  "##..#.......#.#..###.####",
  "##.####.####...#..##....#",
  "###....#.###..####..#..#.",
  "###...#.#.#...##..#.#####",
  "#..###.##......###.#.##.#",
  "#.##########.#.######.##.",
  "........#....#.##...#.##.",
  "#######....#.#..#.#.#...#",
  "#.....#..#.#.#.##...#...#",
  "#.###.#.#####..######..#.",
  "#.###.#.#..#.###..#....##",
  "#.###.#..#.###.#.#..#####",
  "#.....#.#.##..#....##.###",
  "#######.####....##...#..#",
];

/** Empty modules around the code. Readers are promised four. */
export const QUIET = 4;

/** Side of the printed sheet in modules. */
export const SHEET = QR.length + 2 * QUIET;

/** The runs of `#` in a row as `[first, end)`. */
export const runs = (row: string): [number, number][] =>
  [...row.matchAll(/#+/g)].map((m) => [m.index, m.index + m[0].length]);

/** The code as the path of an SVG with one unit per module, border included. */
export const codePath = (): string =>
  QR.flatMap((row, y) =>
    runs(row).map(
      ([a, b]) => `M${a + QUIET} ${y + QUIET}h${b - a}v1h${a - b}z`,
    ),
  ).join("");
