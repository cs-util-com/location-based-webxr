/** Test-only: the browser's small storage in memory. `isFull`: nothing more
 *  can be written, all else works. */
export function memoryStorage() {
  const all = new Map<string, string>();
  return {
    all,
    isFull: false,
    getItem: (key: string) => all.get(key) ?? null,
    setItem(key: string, value: string) {
      if (this.isFull) throw new DOMException("full", "QuotaExceededError");
      all.set(key, value);
    },
    removeItem: (key: string) => void all.delete(key),
  };
}
