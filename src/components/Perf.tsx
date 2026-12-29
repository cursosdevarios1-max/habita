// Ritmo de dibujo: la escena solo se dibuja cuando algo cambia, y la nitidez se ajusta al equipo.
import { useFrame, useThree } from '@react-three/fiber'
import type { EffectComposer } from 'postprocessing'
import { useEffect, useRef } from 'react'
import * as diag from '../lib/diag'
import { onPh } from '../lib/ph'
import { useStore } from '../store'
import { gate } from './ViewGate'

let awakeUntil = 0
let poke: (() => void) | null = null
/** mantiene la escena dibujándose durante `ms`; sin llamadas, la tarjeta de video descansa */
export function wake(ms = 350) {
  awakeUntil = Math.max(awakeUntil, performance.now() + ms)
  poke?.()
}

/** nitidez relativa mientras hay movimiento; quieta, la imagen siempre queda al máximo */
const LEVELS = [1, 0.8, 0.64, 0.5]
/** más de 24 ms por cuadro se siente trabado; por debajo de 17.6 hay margen para subir */
const SLOW = 24,
  FAST = 17.6
const MAX_DPR = 1.75

/** el nivel que aguanta este equipo se recuerda por vista: no se vuelve a buscar en cada giro */
const levels = new Map<string, number>()

/** quieta: en pantallas de resolución normal se dibuja algo más fino, para que marcos y patas delgados no titilen al girar */
const fullDpr = () => Math.min(MAX_DPR, Math.max(1.4, window.devicePixelRatio))
let shownDpr = 0
/** la resolución con la que se está dibujando ahora */
export const currentDpr = () => shownDpr || fullDpr()

export function Perf({ composer }: { composer: React.RefObject<EffectComposer | null> }) {
  const invalidate = useThree((s) => s.invalidate)
  const view = useStore((s) => s.view)
  const s = useRef({ avg: 16, n: 0, last: 0, good: 0, hold: 0, sharp: false, t: 0, before: 0 })

  useEffect(() => {
    poke = () => invalidate(2)
    const un = useStore.subscribe(() => wake())
    const off = onPh(() => wake())
    const up = () => wake()
    document.addEventListener('visibilitychange', up)
    wake(1500)
    return () => {
      un()
      off()
      document.removeEventListener('visibilitychange', up)
      poke = null
    }
  }, [invalidate])

  useEffect(() => {
    diag.setCtx({ vista: view })
    s.current.n = 0
    // al cambiar de vista se compilan materiales: esos cuadros no dicen nada del equipo
    s.current.hold = performance.now() + 1500
  }, [view])

  // antes de dibujar: aquí se cambia la resolución, para que el lienzo nunca se vea vacío
  useFrame((st) => {
    const now = performance.now()
    const p = s.current
    const full = fullDpr()
    const level = levels.get(view) ?? 0
    const moving = now < awakeUntil
    const dt = now - p.last
    p.last = now
    // esperando a que la vista nueva esté lista: cambiar la resolución borraría la imagen que sigue a la vista
    if (gate.busy) {
      p.hold = now + 600
      if (moving) invalidate()
      return
    }
    diag.frame(now, () => ({ dpr: +st.viewport.dpr.toFixed(2), llamadas: st.gl.info.render.calls }))
    if (moving && dt < 150 && now > p.hold) {
      p.avg += (dt - p.avg) * 0.08
      p.n++
      p.good = p.avg < FAST ? p.good + 1 : 0
      if (p.before && p.n > 40) {
        // ¿sirvió? Si el navegador frena la animación (ahorro de batería, ventana tapada), bajar la nitidez
        // no acelera nada: se deja como estaba
        if (p.avg > p.before * 0.9) {
          levels.set(view, Math.max(0, level - 1))
          p.hold = now + 60000
          diag.log('nitidez', { vista: view, regresa: true, ms: +p.avg.toFixed(1) })
        }
        p.before = 0
        p.n = p.good = 0
      } else if (!p.before && p.n > 24 && p.avg > SLOW && level < LEVELS.length - 1) {
        levels.set(view, level + 1)
        diag.log('nitidez', { vista: view, baja: LEVELS[level + 1], ms: +p.avg.toFixed(1) })
        p.n = p.good = 0
        p.before = p.avg
        // si bajó, no vuelve a probar más arriba por un rato: así no oscila
        p.t = now + 20000
      } else if (p.good > 240 && level > 0 && now > p.t) {
        levels.set(view, level - 1)
        p.n = p.good = 0
        p.t = now + 20000
      }
    }
    const want = moving ? Math.max(0.75, full * LEVELS[levels.get(view) ?? 0]) : full
    shownDpr = want
    if (Math.abs(st.viewport.dpr - want) > 0.01) {
      st.setDpr(want)
      st.gl.setPixelRatio(want)
      composer.current?.setSize(st.size.width, st.size.height)
    }
    if (moving) {
      p.sharp = false
      invalidate()
    } else if (!p.sharp) {
      // último cuadro, ya quieta y a toda nitidez
      p.sharp = true
      invalidate()
    }
  }, -2)
  return null
}
