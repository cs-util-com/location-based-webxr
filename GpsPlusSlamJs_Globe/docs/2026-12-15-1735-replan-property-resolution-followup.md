# The chained-replan property can fail on rounding - followup

Resolved. The velocity properties budget position rounding per flight.

`flight-replan.property.test.ts`, "keeps the camera's velocity across chains
of two or three replans", draws its cases at random and failed once in CI on a
commit that did not touch this package. It fails every time for this chain:

- first flight from 0, 0 to 26.065986829784382, 0; `startKm` 3000;
  `landingM` 19880.21370881377; `newLandingM` 19844.802204678723;
  `shiftDeg` 0; `share` 1; `firstDurationMs` 4000
- one later replan: `shiftDeg` 0.01, `newLandingM` 1000, `within` "flight",
  `share` 0

## What is known

- The reading: over a step of 0.000001 ms, a jump of 0.0081324247627393
  against a bound of 0.0081324247626434, so over by about 1e-11 of itself.
- At the moment a flight lands, the step falls to its floor of 1e-6 ms. Over
  that step the positions' float64 resolution alone is about 6e-3 m/ms, which
  is most of the bound: the reading is rounding, not a jump.

## Regression coverage

- `CHAIN_EXAMPLES` includes the chain above and three replans at landing.
- A radial start rate increased by 0.001 per ms on the last join of four
  flights fails the velocity check both midway through the first flight
  (0.25 ms step) and at its landing (1e-6 ms step).
