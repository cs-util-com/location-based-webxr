# Globe assets

The globe's runtime imagery, served at `/globe-assets/` by the design
system's routes and copied whole into the look-dev deploy (`copyAll`).

The imagery pyramid and the global maps are fetched by
`scripts/fetch-globe-assets.mjs`, which records each file's source and
licence in `PROVENANCE.md`; about 2 MB of NASA imagery is committed here.
