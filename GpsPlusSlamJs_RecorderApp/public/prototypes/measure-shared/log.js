// The log of a visit: every fired ray with the pose behind it and what the
// solver said, so that a try on a phone can be worked through afterwards.

/** @param about facts of the visit that do not change, such as the settings */
export function createLog(about = {}) {
  const entries = [];
  const started = new Date().toISOString();
  const add = (kind, data) => {
    entries.push({ kind, atMs: Math.round(performance.now()), ...data });
  };

  const text = () =>
    JSON.stringify(
      { version: 1, started, ...about, entries },
      // Thousandths of a millimetre are more than enough.
      (_, v) => (typeof v === 'number' ? Number(v.toFixed(6)) : v)
    );

  return {
    entries,
    /** `ray` as `stage.fireRay()` gave it, `quality` after it was added. */
    addRay: (ray, pointId, quality) => add('ray', { pointId, ray, quality }),
    /** Anything else worth knowing: a finished point, lost tracking, ... */
    addEvent: (name, data = {}) => add('event', { name, ...data }),
    text,
    /** Copies the log as JSON text. Gives `{ isCopied, text }`, never throws. */
    async copyLog() {
      const json = text();
      return { isCopied: await copyText(json), text: json };
    },
  };
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // No permission or no secure page: the older way may still work.
    const field = document.createElement('textarea');
    field.value = text;
    field.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.append(field);
    field.select();
    const isCopied = document.execCommand('copy');
    field.remove();
    return isCopied;
  }
}
