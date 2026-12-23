# `region-overpass.sh`

## Purpose

A temporary Overpass server on this computer that holds one regional extract,
so that a whole region can be asked for without one request to the public
servers. Needs Docker, or Podman under that name, and `curl` for `start`.

## Public API

- `import <folder> <file.osm.pbf>` - fills a new volume from the extract,
  then prints the seconds, the database size and the peak memory. Fails when
  the volume holds a database already or the extract names no data time.
- `start` - serves it on `127.0.0.1`, waits until the server answers a query
  and prints the address. Also the way on after a restart of the computer: it
  removes the stopped container and keeps the database.
  - Refuses a volume without a finished import, which the image would
    otherwise fill by itself.
  - Refuses a wait that is no whole number of seconds, and a computer without
    `curl`, before it touches a container.
  - Fails when the container is running already, and leaves it alone.
  - Fails after 300 seconds without an answer and names the log to read. The
    container is left as it is; `docker stop` it before the next `start`.
- `stats` - the memory of the running server.
- `remove` - deletes the container **and the database**.
- Environment: `REGION_OVERPASS_NAME` (container and volume,
  `osm-region-overpass`), `REGION_OVERPASS_PORT` (12345),
  `REGION_OVERPASS_CPUS` (4), `REGION_OVERPASS_MEMORY` (8g),
  `REGION_OVERPASS_WAIT_SECONDS` (300, how long `start` waits).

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
- An answer counts only with a `timestamp_osm_base`: the web server is up
  before the database, and an error page is not an answer.
- No updates and no area tables: the tile query uses neither.

## Tests

`region-overpass.test.ts` runs `start` with a fake `docker`, `curl` and
`sleep`: the order of the calls, the wait, a wait that is no number, and giving up. It needs `bash` and
fails, not skips, on a machine without it. The image itself is not tested: an
import that went wrong shows in `compare-tiles.ts`.
