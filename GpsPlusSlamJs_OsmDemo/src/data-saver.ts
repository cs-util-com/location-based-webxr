/**
 * The browser's data saver.
 *
 * @see data-saver.ts.md
 */

/** Whether the browser was told to save data. */
export function savesData(navigator: object): boolean {
  const { connection } = navigator as {
    connection?: { saveData?: unknown };
  };
  return connection?.saveData === true;
}
