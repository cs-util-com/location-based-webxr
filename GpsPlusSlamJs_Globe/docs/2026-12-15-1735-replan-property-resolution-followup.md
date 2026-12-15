# The chained-replan property can fail on rounding - followup

Status: open. Filed 2026-12-15.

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

## What to do

- Either keep the step larger where the flight read has landed, or derive the
  resolution term from the number of roundings in the two differences instead
  of the factor 4.
- Then add the chain above to `CHAIN_EXAMPLES`, and check that a real jump is
  still caught (remove the join's velocity matching: the property must fail).
