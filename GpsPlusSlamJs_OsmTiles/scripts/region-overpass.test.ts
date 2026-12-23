import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Why these tests matter: the import takes the better part of an hour, and
// `start` is what a person runs after a restart of the computer. If it cannot
// get past the stopped container, the only way out deletes that import; if it
// returns too early, a build started at once fails every cell.
//
// They need `bash`, as the script does. On a machine without it they fail with
// "bash did not run"; they are not skipped, so a gate never passes unseen.
// Docker, curl and sleep are fakes, so nothing else is needed.

const SCRIPT = fileURLToPath(new URL("region-overpass.sh", import.meta.url));

/** One container, whose state is the file `container`; none without it. */
const DOCKER = `#!/usr/bin/env bash
echo "docker $*" >>calls
state=$(cat container 2>/dev/null || true)
case "$1 $2" in
"run -d")
  [[ -z "$state" ]] || { echo "the name is already in use" >&2; exit 125; }
  echo running >container ;;
"rm -f") rm -f container ;;
rm*)
  [[ "$state" == exited ]] || { echo "cannot remove" >&2; exit 1; }
  rm container ;;
esac
`;

/** Fails as often as the file `busy` has lines, then prints `answer`. */
const CURL = `#!/usr/bin/env bash
echo "curl $*" >>calls
if [[ -s busy ]]; then sed -i.old 1d busy; exit 22; fi
cat answer
`;
const SLEEP = `#!/usr/bin/env bash
echo "sleep $*" >>calls
`;
const ANSWER = `{"osm3s": {\n    "timestamp_osm_base": "2026-12-16T21:21:18Z"}}`;

// Each case starts several bash processes, which takes seconds on a busy
// Windows computer. Longer than the limit of one script run below.
vi.setConfig({ testTimeout: 30_000 });

let folder = "";
const at = (name: string): string => path.join(folder, name);
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "region-overpass-"));
  for (const [name, text] of Object.entries({
    docker: DOCKER,
    curl: CURL,
    sleep: SLEEP,
  })) {
    writeFileSync(at(name), text, { mode: 0o755 });
  }
  writeFileSync(at("answer"), ANSWER);
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function start(waitSeconds: number | string = 60) {
  // The shell itself puts the fakes first: `$PWD` is a path in its own form,
  // on Windows too, where the caller's form would not do.
  const run = spawnSync(
    "bash",
    ["-c", 'PATH="$PWD:$PATH" exec bash "$0" start', SCRIPT],
    {
      cwd: folder,
      encoding: "utf8",
      // A `start` that never gives up has to fail here, not hang.
      timeout: 20_000,
      env: {
        ...process.env,
        REGION_OVERPASS_NAME: "test-overpass",
        REGION_OVERPASS_PORT: "12345",
        REGION_OVERPASS_WAIT_SECONDS: String(waitSeconds),
      },
    },
  );
  if (run.error !== undefined) {
    throw new Error("bash did not run", { cause: run.error });
  }
  const calls = existsSync(at("calls"))
    ? readFileSync(at("calls"), "utf8").trimEnd().split("\n")
    : [];
  return { ...run, calls };
}
const indexOf = (calls: readonly string[], begin: string): number =>
  calls.findIndex((call) => call.startsWith(begin));

describe("region-overpass.sh start", () => {
  // Why this test matters: bash cannot compute with "5m" or "08", and the loop
  // took the error for "not yet" and never ended.
  it.each(["5m", "08", "-1", ""])(
    "refuses a wait of %j before it touches a container",
    (wait) => {
      rmSync(at("answer"));
      const { status, stderr, calls } = start(wait);
      expect(status).toBe(2);
      expect(stderr).toContain("REGION_OVERPASS_WAIT_SECONDS");
      expect(calls).toEqual([]);
    },
  );

  it("removes a stopped container before it runs the new one, and keeps the volume", () => {
    writeFileSync(at("container"), "exited\n");
    const { status, calls } = start();
    expect(status).toBe(0);
    const removed = calls.indexOf("docker rm test-overpass");
    expect(removed).toBeGreaterThan(-1);
    expect(indexOf(calls, "docker run -d")).toBeGreaterThan(removed);
    expect(calls.join("\n")).not.toMatch(/volume (rm|prune)|docker rm .*-v/);
  });

  it("starts when there is no container yet", () => {
    const { status, stdout } = start();
    expect(status).toBe(0);
    expect(stdout).toBe("http://127.0.0.1:12345/api/interpreter\n");
  });

  // A build may be asking it at this moment.
  it("leaves a running container alone and fails", () => {
    writeFileSync(at("container"), "running\n");
    const { status, stderr } = start();
    expect(status).not.toBe(0);
    expect(stderr).toContain("already in use");
    expect(readFileSync(at("container"), "utf8")).toBe("running\n");
  });

  it("returns only after the server answered", () => {
    writeFileSync(at("busy"), "1\n2\n");
    const { status, stdout, calls } = start();
    expect(status).toBe(0);
    expect(calls.filter((call) => call.startsWith("curl")).length).toBe(3);
    expect(calls.filter((call) => call.startsWith("sleep")).length).toBe(2);
    expect(calls.at(-1)).toContain("http://127.0.0.1:12345/api/interpreter");
    expect(stdout).toBe("http://127.0.0.1:12345/api/interpreter\n");
  });

  // The web server is up before the database is, and may answer 200 with an
  // error page. Only an answer with a data time comes from the database.
  it.each([
    ["nothing answers", { busy: "1\n".repeat(1000) }],
    ["the answer has no data time", { answer: "<p>runtime error</p>" }],
  ])("gives up when %s, and says where to look", (_, files) => {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(at(name), text);
    }
    const { status, stdout, stderr } = start(0);
    expect(status).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("no answer after 0 s");
    expect(stderr).toContain("docker logs test-overpass");
  });
});
