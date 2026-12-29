// Guardado de proyectos en IndexedDB, un registro por proyecto. localStorage topaba en ~5 MB para todo
// y, al llenarse, se perdían las fotos de todos los proyectos sin avisar. Aquí caben cientos de MB y
// un fallo al guardar un proyecto no toca a los demás.
import type { Project } from '../types'
import { log } from './diag'

const OLD = 'habita.projects.v1'
const MOVED = 'habita.projects.movidos'
const DB = 'habita'
const STORE = 'projects'

let db: IDBDatabase | null = null

const wrap = <T>(r: IDBRequest<T>) =>
  new Promise<T>((res, rej) => {
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' })
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
    r.onblocked = () => rej(new Error('bloqueada'))
  })
}

/** el dato queda escrito solo cuando la transacción completa, no cuando la petición responde */
function write(fn: (s: IDBObjectStore) => void): Promise<void> {
  return new Promise((res, rej) => {
    if (!db) return rej(new Error('sin base de datos'))
    const t = db.transaction(STORE, 'readwrite')
    t.oncomplete = () => res()
    t.onabort = () => rej(t.error ?? new Error('transacción cancelada'))
    t.onerror = () => rej(t.error)
    fn(t.objectStore(STORE))
  })
}

function oldProjects(): Project[] {
  try {
    const a = JSON.parse(localStorage.getItem(OLD) ?? '[]')
    return Array.isArray(a) ? a : []
  } catch {
    return []
  }
}

/** abre la base y trae los proyectos; la primera vez pasa los que estaban en localStorage */
export async function loadProjects(): Promise<Project[]> {
  try {
    db = await open()
    db.onversionchange = () => db?.close()
    if (!localStorage.getItem(MOVED)) {
      const old = oldProjects()
      if (old.length) {
        await write((s) => old.forEach((p) => s.put(p)))
        const back = await wrap(db.transaction(STORE).objectStore(STORE).count())
        if (back < old.length) throw new Error('la copia quedó incompleta')
      }
      // la copia vieja se queda donde estaba, como respaldo
      localStorage.setItem(MOVED, '1')
      log('guardado: migrado', { proyectos: old.length })
    }
    const all = await wrap(db.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<Project[]>)
    return all.sort((a, b) => b.updatedAt - a.updatedAt)
  } catch (e) {
    // navegación privada o base dañada: se sigue con lo de antes
    db = null
    log('guardado: sin IndexedDB', { msg: String(e) })
    return oldProjects()
  }
}

/** ids borrados en esta sesión: una escritura atrasada no debe revivirlos */
const gone = new Set<string>()

/** guarda un proyecto; rechaza si no quedó escrito */
export async function saveProject(p: Project): Promise<void> {
  if (gone.has(p.id)) return
  const t0 = performance.now()
  if (db) await write((s) => s.put(p))
  else localStorage.setItem(OLD, JSON.stringify([p, ...oldProjects().filter((x) => x.id !== p.id)]))
  const ms = Math.round(performance.now() - t0)
  if (ms > 60) log('guardado lento', { ms })
}

export async function removeProject(id: string): Promise<void> {
  gone.add(id)
  if (db) await write((s) => s.delete(id))
  // también de la copia vieja: si algún día se vuelve a leer, no debe reaparecer
  const old = oldProjects()
  if (old.some((p) => p.id === id)) localStorage.setItem(OLD, JSON.stringify(old.filter((p) => p.id !== id)))
}

export const inDatabase = () => !!db

/** qué decirle a la persona cuando no se pudo guardar */
export function saveError(e: unknown): string {
  const name = (e as DOMException)?.name
  return name === 'QuotaExceededError'
    ? 'No cabe en el espacio de este navegador: tus últimos cambios NO están guardados. Quita fotos o exporta el proyecto (JSON).'
    : 'No se pudo guardar: tus últimos cambios NO están guardados. Exporta el proyecto (JSON) para no perderlos.'
}

/** pide que el navegador no borre los datos cuando le falte espacio en disco */
export function keepStorage() {
  navigator.storage?.persist?.().catch(() => {})
}

export async function storageUse(): Promise<{ used: number; quota: number } | null> {
  const e = await navigator.storage?.estimate?.().catch(() => null)
  return e && e.quota ? { used: e.usage ?? 0, quota: e.quota } : null
}
