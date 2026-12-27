// Keeps the screen on while somebody acts. The phone takes that back whenever
// the page is out of sight, so it is asked for again when acting goes on.
export function createAwake() {
  let lock = null;
  let isWanted = false;
  return {
    hold() {
      isWanted = true;
      if (lock && !lock.released) return;
      navigator.wakeLock?.request("screen").then(
        (given) => {
          lock = given;
          if (!isWanted) void given.release();
        },
        () => {},
      );
    },
    release() {
      isWanted = false;
      void lock?.release();
      lock = null;
    },
  };
}
