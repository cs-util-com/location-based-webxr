# tries/

Trials of what can stand on a street, each off without its key in the page's
`?try=<key>,<key>` (`all` for every one). Not tested, not for release.

- `surface`: carriageways in the tone of their mapped surface, manhole covers.
- `paint`: lane, edge and stop lines, turn arrows, cycle and bus lanes.
- `kerb`: raised kerb stones, lowered at crossings and drives.
- `cars`, `carpark`: parked cars at the kerb; car parks with bays.
- `signals`: traffic lights, stop and give-way signs. `stops`: bus and tram stops.
- `wires`: masts and wires over electrified tracks. `power`: lines on towers and poles.
- `airport`: runways, taxiways, aprons, planes. `cranes`: building sites, quay cranes.
- `terrace`: tables, parasols and market stalls. `play`: playground equipment.

`kit.ts` holds what they share. A model placed many times goes out as a
`PropKind` (one mesh, seven numbers a place) and is drawn as instances; lines
and wires go into the one mesh of `near-details.ts`. Every choice is seeded by
the object's id, so it is the same at every visit.
