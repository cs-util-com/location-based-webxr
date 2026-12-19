# `region-overpass.sh`

## Purpose

A temporary Overpass server on this computer that holds one regional extract,
so that a whole region can be asked for without one request to the public
servers. Needs Docker, or Podman under that name.

## Public API

- `import <folder> <file.osm.pbf>` - fills a new volume from the extract,
  then prints the seconds, the database size and the peak memory. Fails when
  the volume holds a database already or the extract names no data time.
- `start` - serves it on `127.0.0.1` and prints the address. Refuses a
  volume without a finished import, which the image would otherwise fill by
  itself.
- `stats` - the memory of the running server.
- `remove` - deletes the container **and the database**.
- Environment: `REGION_OVERPASS_NAME` (container and volume,
  `osm-region-overpass`), `REGION_OVERPASS_PORT` (12345),
  `REGION_OVERPASS_CPUS` (4), `REGION_OVERPASS_MEMORY` (8g).

## Invariants & assumptions

- The image is pinned by digest, and the import runs without a network.
- The data time is the extract's own replication time. It becomes
  `timestamp_osm_base` of every answer and so the data age of every tile.
- The database lives in a volume, not in a folder of a Windows host: the
  server needs sockets and memory maps that such a folder serves badly.
- The id tables are not compressed, for speed. With
  `--map-compression-method=gz` on `update_database`, Switzerland took 7.6 GB
  instead of 54 GB and gave the same bytes in all 209 tiles compared, but the
  import took 1.6 times as long and the build about twice.
- No updates and no area tables: the tile query uses neither.

## Tests

None: it is a thin layer over the image. An import that went wrong shows in
`compare-tiles.ts`.
