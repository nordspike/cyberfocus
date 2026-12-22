/** A Storage that lives in memory, for tests. `failWrites` makes every later write throw. */
export function memoryStorage(initial: Record<string, string> = {}): Storage & { failWrites: boolean } {
  const data = new Map(Object.entries(initial))
  return {
    failWrites: false,
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem(key, value) {
      if (this.failWrites) throw new DOMException("The quota has been exceeded.", "QuotaExceededError")
      data.set(key, String(value))
    },
  }
}
