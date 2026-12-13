// Node 25+ exposes a broken globalThis.localStorage placeholder when --localstorage-file is not passed.
// Ensure a standards-compliant in-memory Storage exists for isolated Vitest specs.
function makeMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear() { store.clear() },
    getItem(k: string) { return store.has(String(k)) ? store.get(String(k))! : null },
    key(i: number) { return Array.from(store.keys())[i] ?? null },
    removeItem(k: string) { store.delete(String(k)) },
    setItem(k: string, v: string) { store.set(String(k), String(v)) },
  }
}

for (const name of ['localStorage', 'sessionStorage'] as const) {
  const cur = (globalThis as Record<string, unknown>)[name] as Partial<Storage> | undefined
  if (!cur || typeof cur.clear !== 'function' || typeof cur.getItem !== 'function' || typeof cur.setItem !== 'function') {
    const mem = makeMemoryStorage()
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: mem })
    if (typeof window !== 'undefined') {
      Object.defineProperty(window, name, { configurable: true, writable: true, value: mem })
    }
  }
}
