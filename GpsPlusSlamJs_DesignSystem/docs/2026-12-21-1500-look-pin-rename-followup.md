# Rename the look pin of the globe lab's smokes

- What: the lab's smokes pin the far clouds' plain look (no sun-side
  shading, no haze cut, no bluer sea) through an override named
  `withPreRound4Look` (`labs/globe/globe-lab.js` and its sidecar, and the
  smoke specs that use it).
- Why: the name tells when the look was made, not what it is. A reader has
  to know the history to know what it pins.
- Proposed: a name that says what it sets, for example `withPlainCloudLook`
  or `withFlatFarClouds`, in the lab, its sidecar and every spec at once.
- Not done yet: it touches several specs that measure pixels, so it goes in
  a change of its own, with the lab's smokes run.
