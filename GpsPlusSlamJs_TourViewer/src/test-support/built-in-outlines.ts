/**
 * Test-only: the outlines of the characters that the page paints itself, 240
 * rows each, for tests without a canvas. Each is a list of lengths to base 36:
 * so many clear cells, then so many solid ones, and so on.
 */

import type { FigureLayout } from "../theater/figure-warp";
import type { Pixels } from "../theater/figure-picture";

const HEIGHT = 240;
const OUTLINES: Readonly<
  Record<
    "king" | "jester" | "squirrel",
    {
      readonly width: number;
      readonly layout: FigureLayout;
      readonly runs: string;
    }
  >
> = {
  king: {
    width: 120,
    layout: { crownTop: 0.03, neck: 0.33 },
    runs: "oz 2 39 4 38 4 37 6 35 8 34 8 33 a 31 c 2e 2 j e j 2 1s 4 h e h 4 1s 5 f g f 5 1s 6 d i d 6 1t 7 b i b 7 1u 8 9 k 9 8 1u a 6 m 6 a 1u b 5 m 5 b 1u d 2 o 2 d 1u 1i 1v 1g 1w 1g 1w 1g 1w 1g 1w 1g 1w 1g 1w 1g 1w 1g 1x 1e 1y 1e 20 1a 21 1c 1z 1e 1x 1g 1w 1g 1v 1i 1t 1k 1s 1k 1s 1k 1s 1k 1s 1k 1s 1k 1r 1m 1q 1m 1r 1k 1s 1k 1s 1k 1s 1k 1s 1k 1s 1k 1t 1i 1v 1g 1w 1g 1x 1e 1z 1c 21 1a 23 18 24 18 25 16 27 14 29 12 2a 12 2b 10 2d y 2g u 2j s 2m o 2p m 2s i 2v g 2w g 2w g 2w g 2w g 2w g 2w g 2w g 2q 4 2 g 2 4 2f 12 27 18 22 1c 1x 1i 1t 1k 1q 1o 1n 1q 1l 1s 1j 1u 1i 1u 1h 1w 1g 1w 1g 1w 1f 1y 1e 1y 1e 1y 1e 1y 1e 1y 1d 20 1c 20 1b 22 1a 22 19 24 18 24 18 24 17 26 16 26 15 28 14 28 13 2a 12 2a 12 2a 12 2a 11 2c 10 2c 10 2c 10 2c z 2e y 2e y 2e y 2e y 2e x 2g w 2g w 2g w 2g w 2g w 2g w 2g w 2g w 2g w 2g w 2g w 2g x 2e y 2e y 2e y 2e y 2e y 2e z 2c 10 2c 10 2c 11 2a 12 2a 12 2a 12 2a 13 28 14 28 14 28 15 26 16 26 17 24 18 24 18 23 1a 22 1a 22 1b 20 1c 20 1c 20 1c 20 1c 20 1c 20 1c 20 1c 20 1b 22 1a 22 1a 22 1a 22 1a 22 1a 22 1a 22 1a 22 19 23 19 23 19 23 19 24 18 24 18 24 18 24 18 24 18 24 18 24 18 24 17 26 16 26 16 26 16 26 16 26 16 26 16 26 16 26 16 26 16 26 15 28 14 28 14 28 14 28 14 28 14 28 14 28 14 28 14 28 13 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 11 2c 10 2c 10 2c 10 2c 10 2c 10 2c z 2e y 2e y 2e y 2e y 2e y 2e 12 26 1c 1u 1o 1i 1x 1c 20 1c 20 1c 21 1a 23 18 26 h 6 h 2c a c a 7w",
  },
  jester: {
    width: 120,
    layout: { crownTop: 0.03, neck: 0.33 },
    runs: "rz q 2h 10 2a 14 25 1a 21 1c 1y 1g 1v 1i 1t 1k 1q 1o 1o 1o 1n 1q 1l 1s 1j 1u 1i 1u 1h 1w 1f 1y 1e 1y 1d 20 1c 20 1b 22 1a 22 1a 22 19 24 18 24 18 24 18 24 17 26 16 9 3 1i 3 9 16 7 6 1g 6 7 15 7 8 1e 8 7 14 6 b 1a b 6 14 5 b 1c b 5 14 4 c 1c c 4 14 3 d 1c d 3 13 4 c 1e c 4 11 6 b 1e b 6 z 7 b 1e b 7 x 9 a 1e a 9 w 9 a 1e a 9 w 9 a 1e a 9 w 9 a 1e a 9 x 7 b 1e b 7 z 5 c 1e c 5 1h 1e 1y 1e 1y 1e 1y 1e 1z 1c 20 1c 20 1c 21 1a 22 1a 22 1a 23 18 24 18 25 16 27 14 28 14 29 12 2b 10 2d y 2f w 2h u 2k q 2n o 2q k 2u g 2w g 2w g 2w g 2w g 2w g 2w g 2w g 2q 4 2 g 2 4 2f 12 27 18 22 1c 1x 1i 1t 1k 1q 1o 1n 1q 1l 1s 1j 1u 1i 1u 1h 1w 1g 1w 1g 1w 1f 1y 1e 1y 1e 1y 1e 1y 1e 1y 1d 20 1c 20 1b 22 1a 22 19 24 18 24 18 24 17 26 16 26 15 28 14 28 13 2a 12 2a 12 2a 12 2a 11 2c 10 2c 10 2c 10 2c z 2e y 2e y 2e y 2e y 2e x 2g w 2g w 2g w 2g w 2g w 2g w 2g w 2g w 2g w 2g w 2g w 2g x 2e y 2e y 2e y 2e y 2e y 2e z 2c 10 2c 10 2c 11 2a 12 2a 12 2a 12 2a 13 28 14 28 14 28 15 26 16 26 17 24 18 24 18 23 1a 22 1a 22 1b 20 1c 20 1c 20 1c 20 1c 20 1c 20 1c 20 1c 20 1b 22 1a 22 1a 22 1a 22 1a 22 1a 22 1a 22 1a 22 19 23 19 23 19 23 19 24 18 24 18 24 18 24 18 24 18 24 18 24 18 24 17 26 16 26 16 26 16 26 16 26 16 26 16 26 16 26 16 26 16 26 15 28 14 28 14 28 14 28 14 28 14 28 14 28 14 28 14 28 13 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 11 2c 10 2c 10 2c 10 2c 10 2c 10 2c z 2e y 2e y 2e y 2e y 2e y 2e 12 26 1c 1u 1o 1i 1x 1c 20 1c 20 1c 21 1a 23 18 26 h 6 h 2c a c a 7w",
  },
  squirrel: {
    width: 120,
    layout: { crownTop: 0.03, neck: 0.33 },
    runs: "of 6 u 6 25 8 s 8 23 a q 9 23 b o b 22 c m c 22 c m c 22 d k d 21 e k e 20 f i f 21 e i e 22 f g f 22 f g f 22 f g f 22 f g f 22 f f g 23 e 1 t 24 18 24 18 25 16 27 14 28 14 29 12 2a 12 2a 12 2a 12 29 14 27 16 26 16 25 18 23 19 23 1a 22 1a 21 1c 20 1c 20 1c 1z 1e 1y 1e 1y 1e 1y 1e 1y 1e 1y 1e 1y 1e 1y 1e 1y 1e 1y 1e 1y 1e 1y 1e 1y 1e 1z 1c 20 1c 20 1c 21 1a 22 1a 22 1a 23 18 24 18 25 16 27 14 28 14 29 12 2b 10 2d y 2f w 2h u 2k q 2n o 2q k 2u g 2w g 2w g 2w g 2w g 2w g 2w g 2w g 2q 4 2 g 2 4 2f 12 27 18 22 1c 1x 1i 1t 1k 1q 1o 1n 1q 1l 1s 1j 1u 8 5 15 1u 6 9 12 1w 4 b 11 1w 3 d 10 1w 2 e z 1y 1 f y 2f x 2f x 2f x 2g v 2h v 2h u 2j t 2j s 2k s 2l r 2l q 2m q 2m p 2n p 2o n 2p n 2p n 2p n 2p m 2q m 2q m 2q m 2q l 2r l 2s k 2s k 2s k 2s j 2t j 2t j 2t j 2t j 2t j 2t j 2t j 2t j 2t j 2t j 2t j 2t k 2s k 2s k 2s k 2s k 2s k 2s l 2r l 2r l 2q n 2p n 2p n 2p n 2p o 2o o 2o o 2o p 2n p 2n q 2m q 2m q 2l s 2k s 2k t 2j t 2j t 2j t 2j t 2i u 2i u 2i u 2i t 2j t 2i u 2i u 2i u 2i u 2h v 2h v 2h u 2i u 2i u 2i u 2h v 2h v 2h v 2g w 2g w 2g w 2f x 2f w 2g w 2g w 2f x 2f x 2e y 2e y 2e y 2d z 2d z 2c z 2d z 2c 10 2c 10 2b 11 2b 11 2a 12 29 13 29 13 28 13 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 12 2a 11 2c 10 2c 10 2c 10 2c 10 2c 10 2c z 2e y 2e y 2e y 2e y 2e y 2e 12 26 1c 1u 1o 1i 1x 1c 20 1c 20 1c 21 1a 23 18 26 h 6 h 2c a c a 7w",
  },
};

export const BUILT_IN_OUTLINES = Object.entries(OUTLINES).map(
  ([id, { width, layout, runs }]) => {
    const data = new Uint8ClampedArray(width * HEIGHT * 4);
    let at = 0;
    runs.split(" ").forEach((length, i) => {
      const end = at + parseInt(length, 36);
      if (i % 2 === 1) for (; at < end; at++) data[at * 4 + 3] = 255;
      at = end;
    });
    const pixels: Pixels = { data, width, height: HEIGHT };
    return { id, pixels, layout };
  },
);
