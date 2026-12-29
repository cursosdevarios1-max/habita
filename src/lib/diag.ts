// Registro de rendimiento y fallas. Vive en memoria y se puede descargar desde Proyecto → Diagnóstico;
// en desarrollo, además, el servidor de Vite lo escribe en logs/habita.log.
// Solo guarda números y nombres de eventos: nunca el proyecto, ni su nombre, ni imágenes.

export type DiagEvent = { t: number; k: string; [x: string]: unknown }

const MAX = 1500
const ring: DiagEvent[] = []
let pending: DiagEvent[] = []
let timer = 0
/** estado que acompaña a cada tirón: qué vista había, qué se estaba recalculando */
const ctx: Record<string, unknown> = {}

export const setCtx = (p: Record<string, unknown>) => Object.assign(ctx, p)

export function log(k: string, data: Record<string, unknown> = {}) {
  const e: DiagEvent = { t: Math.round(performance.now()), k, ...data }
  ring.push(e)
  if (ring.length > MAX) ring.shift()
  if (import.meta.env.DEV) {
    pending.push(e)
    if (!timer) timer = window.setTimeout(flush, 1500)
  }
}

function flush() {
  timer = 0
  const lines = pending
  pending = []
  if (lines.length)
    fetch('/__habita/log', { method: 'POST', body: lines.map((l) => JSON.stringify(l)).join('\n') + '\n', keepalive: true }).catch(() => {})
}

const clean = (v: unknown) =>
  String(v ?? '')
    .replace(/data:[^\s"')]+/g, 'data:…')
    .slice(0, 400)

let started = false
export function startDiag() {
  if (started) return
  started = true
  log('inicio', {
    dpr: devicePixelRatio,
    w: innerWidth,
    h: innerHeight,
    nucleos: navigator.hardwareConcurrency,
    webgpu: 'gpu' in navigator,
  })
  window.addEventListener('error', (e) => log('error', { msg: clean(e.message), en: clean(e.filename?.split('/').pop()) + ':' + e.lineno }))
  window.addEventListener('unhandledrejection', (e) => log('error', { msg: clean((e.reason as Error)?.message ?? e.reason) }))
  try {
    // tareas que traban la página más de 80 ms, con lo que se estaba haciendo
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (e.duration > 80) log('tarea larga', { ms: Math.round(e.duration), ...ctx })
    }).observe({ entryTypes: ['longtask'] })
  } catch {
    /* Safari no lo tiene */
  }
}

// ---------- cuadros ----------

const F = { last: 0, n: 0, sum: 0, worst: 0, slow: 0, from: 0 }
/** se llama en cada cuadro dibujado; resume cada 5 s de movimiento y anota los tirones sueltos */
export function frame(now: number, extra: () => Record<string, unknown>) {
  const dt = now - F.last
  F.last = now
  // un hueco largo es que no había nada que dibujar, no un cuadro lento
  if (dt > 400 || dt <= 0) return
  if (!F.n) F.from = now
  F.n++
  F.sum += dt
  F.worst = Math.max(F.worst, dt)
  if (dt > 34) F.slow++
  if (dt > 90) log('tirón', { ms: Math.round(dt), ...ctx, ...extra() })
  if (now - F.from > 5000) {
    log('cuadros', { fps: Math.round((1000 * F.n) / F.sum), peor: Math.round(F.worst), lentos: F.slow, de: F.n, ...ctx, ...extra() })
    F.n = F.sum = F.worst = F.slow = 0
  }
}

export function diagText(): string {
  return ring.map((e) => JSON.stringify(e)).join('\n') + '\n'
}

if (import.meta.env.DEV) (window as unknown as { __diag: unknown }).__diag = ring
