// Lo mínimo del navegador para probar sin abrir uno: almacenamiento, eventos y una base de datos en memoria.
import { loadEngine } from '../src/engine'

const store = new Map<string, string>()
const localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
}

type Row = { id: string }
/** contenido de la base y si la próxima escritura debe fallar (disco lleno) */
export const disk = { rows: new Map<string, Row>(), full: false }

type Req = { result: unknown; error: unknown; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void }
const later = (fn: () => void) => setTimeout(fn, 0)
const request = (result: () => unknown): Req => {
  const r: Req = { result: undefined, error: null }
  later(() => {
    r.result = result()
    r.onsuccess?.()
  })
  return r
}

function transaction() {
  const t = {
    error: null as unknown,
    oncomplete: undefined as (() => void) | undefined,
    onabort: undefined as (() => void) | undefined,
    onerror: undefined as (() => void) | undefined,
    objectStore: () => ({
      // como el navegador: guarda una copia, y nada queda escrito si la transacción se cancela
      put: (row: Row) => void work.push(() => disk.rows.set(row.id, structuredClone(row))),
      delete: (id: string) => void work.push(() => disk.rows.delete(id)),
      getAll: () => request(() => structuredClone([...disk.rows.values()])),
      count: () => request(() => disk.rows.size),
    }),
  }
  const work: (() => void)[] = []
  later(() => {
    if (disk.full && work.length) {
      t.error = new DOMException('sin espacio', 'QuotaExceededError')
      t.onabort?.()
      return
    }
    work.forEach((w) => w())
    t.oncomplete?.()
  })
  return t
}

const indexedDB = {
  open: () => {
    const r = request(() => ({ transaction, close() {}, createObjectStore() {} }))
    later(() => r.onupgradeneeded?.())
    return r
  },
}

const page = new EventTarget()
Object.assign(globalThis, {
  localStorage,
  indexedDB,
  window: Object.assign(page, { setTimeout, clearTimeout, localStorage }),
  document: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
  matchMedia: () => ({ matches: false }),
})

await loadEngine()
