# The chained-replan property can fail on rounding - followup

Resolved. The velocity properties read each side of a replan on its own
flight, and a bound of its own holds the position gap between the two.

`flight-replan.property.test.ts`, "keeps the camera's velocity across chains
of two or three replans", draws its cases at random and failed once in CI on a
commit that did not touch this package. The following chain reproduces the
rounding error when a difference spans two flights.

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

- `CHAIN_EXAMPLES` includes the chain above and others replanned at the
  landing; the single replan's property has two of its own.
- Checked once by hand, held by no test: the properties turn red when a
  replan's radial start rate is raised by 0.001 per ms or lowered by a
  tenth, when its ground rate is lowered by a tenth, and when a replan of a
  landed flight starts at 1e-6 per ms.

## Acceleration within the measuring step

One chain in about 160,000 drawn evenly measured 0.0256 against a bound of
0.0206 m/ms over 0.15 ms. The camera gathers speed within that step.
The property limits the step on a braking path to 0.05 ms, where this
chain and its finer steps pass.

- first flight from -23.014665800000003, -52.628151599999995 to
  20.584035220000004, -66.77838072; `startKm` 14052.65776; `landingM`
  17501.808864; `newLandingM` 3701.613762; `shiftDeg` 0; `share` 1;
  `firstDurationMs` 4000
- then `shiftDeg` 0, `newLandingM` 5763.741655, `within` "flight", `share`
  0.590578
- then `shiftDeg` 0.0907968486472174, `newLandingM` 16316.294725, `within`
  "join", `share` 0.114943

Another chain measured 3.81e-5 against 1.28e-5 m/ms over the entire
0.0375 ms since the previous replan. The property samples at most a tenth
of the elapsed time on the flight it reads when that time is positive.
Both chains are in `CHAIN_EXAMPLES`. The rounding allowance stays at 8 units.

## Repeated landing

A repeated replan at the same place and height can leave both the path
length and the cruise speed zero. The stationary replan takes the minimum
duration of 2,000 ms. A separate test checks its duration and position.
