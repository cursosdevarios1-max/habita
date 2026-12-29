// Cambio de vista sin congelar la página. Los materiales de la vista nueva se compilan en paralelo mientras la
// imagen anterior sigue en pantalla, y se muestra ya terminada con un fundido corto.
import { useThree } from '@react-three/fiber'
import type { EffectComposer } from 'postprocessing'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { log } from '../lib/diag'
import type { ViewMode } from '../types'
import { wake } from './Perf'

export const gate = { busy: false }
const subs = new Set<() => void>()
const setBusy = (v: boolean) => {
  if (gate.busy === v) return
  gate.busy = v
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}
/** `shown`: lo que se ve de verdad; se queda en la vista anterior hasta que la nueva está lista */
export function useGate(now: string) {
  const busy = useSyncExternalStore(subscribe, () => gate.busy)
  const [shown, setShown] = useState(now)
  useEffect(() => {
    if (busy) return
    // el lienzo se entera un instante después que la página: se le da tiempo de avisar que está ocupado
    const t = setTimeout(() => !gate.busy && setShown(now), 90)
    return () => clearTimeout(t)
  }, [now, busy])
  return { busy, shown }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** tope de espera por la primera vuelta de luz: después se muestra aunque siga afinándose */
const LIGHT_WAIT = 6000

export function ViewGate({ composer, id, ready }: { composer: React.RefObject<EffectComposer | null>; id: string; ready?: () => boolean }) {
  const { gl, scene, camera } = useThree()
  const waitFor = useRef(ready)
  waitFor.current = ready
  useLayoutEffect(() => {
    // leer el registro de cada programa obliga a esperar a que termine de compilar, uno por uno
    if (!import.meta.env.DEV || !(window as unknown as { __shaderErrors?: boolean }).__shaderErrors) gl.debug.checkShaderErrors = false
  }, [gl])
  useLayoutEffect(() => {
    const c = composer.current
    if (!c) return
    let gone = false
    const t0 = performance.now()
    c.render = () => {}
    setBusy(true)
    const open = () => {
      delete (c as { render?: unknown }).render
      setBusy(false)
      gl.domElement.animate?.([{ opacity: 0.25 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' })
      wake(900)
    }
    const run = async () => {
      // un respiro para que la escena nueva termine de montarse y ponga su cielo
      await sleep(40)
      if (gone) return
      const rt = gl.getRenderTarget()
      // con el mismo destino que usa el compositor: de él depende qué variante de cada programa se compila
      gl.setRenderTarget(c.inputBuffer)
      let done: Promise<unknown> = Promise.resolve()
      try {
        done = gl.compileAsync(scene, camera)
      } finally {
        gl.setRenderTarget(rt)
      }
      const t1 = performance.now()
      await Promise.race([done, sleep(8000)])
      const t2 = performance.now()
      while (!gone && waitFor.current && !waitFor.current() && performance.now() - t0 < LIGHT_WAIT) await sleep(30)
      if (gone) return
      open()
      log('cambio de vista', {
        a: id,
        total: Math.round(performance.now() - t0),
        encolar: Math.round(t1 - t0 - 40),
        compilar: Math.round(t2 - t1),
        luz: Math.round(performance.now() - t2),
      })
    }
    void run().catch((e) => {
      console.warn('[vista]', e)
      if (!gone) open()
    })
    return () => {
      gone = true
      delete (c as { render?: unknown }).render
    }
  }, [id, gl, scene, camera, composer])
  // si la escena se desmonta a media espera, nada debe quedarse detenido
  useEffect(() => () => setBusy(false), [])
  return null
}

const NAME: Record<ViewMode, string> = { plan: 'plano', '3d': 'maqueta', split: 'maqueta', exterior: 'exterior', walk: 'interior' }
/** aviso discreto: solo aparece si la espera se nota */
export function GateChip({ view }: { view: ViewMode }) {
  const busy = useSyncExternalStore(subscribe, () => gate.busy)
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!busy) return setShow(false)
    const t = setTimeout(() => setShow(true), 220)
    return () => clearTimeout(t)
  }, [busy])
  return show ? (
    <div className="gate-chip" role="status">
      <i />
      Preparando {NAME[view] ?? 'la vista'}…
    </div>
  ) : null
}
