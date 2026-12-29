import { Download, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as THREE from 'three'
import { shotCamera } from '../lib/framing'
import { live } from '../lib/live'
import type { TraceHandle, TraceProgress } from '../lib/pathtrace'
import { useStore } from '../store'

const QUALITY = [
  // con el limpiador de ruido bastan muchas menos muestras que sin él
  { id: 'fast', name: 'Rápido', samples: 24, width: 1280 },
  { id: 'good', name: 'Bueno', samples: 64, width: 1600 },
  { id: 'max', name: 'Máximo', samples: 300, width: 1920 },
] as const

const STAGE: Record<TraceProgress['stage'], string> = {
  building: 'Preparando la escena…',
  compiling: 'Compilando el trazador…',
  rendering: 'Trazando',
  denoising: 'Limpiando ruido…',
  done: 'Listo',
}

/**
 * Render final de la vista actual con trazado de rayos: luz rebotada, sombras y reflejos calculados,
 * no aproximados. Es una imagen fija que se va afinando; la vista en vivo se pausa mientras tanto.
 */
export function FinalRender({ name, onClose }: { name: string; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = useRef<HTMLCanvasElement>(null)
  /** exposición con la que se copió la vista previa */
  const stillExp = useRef(1)
  const handle = useRef<TraceHandle | null>(null)
  const [quality, setQuality] = useState<(typeof QUALITY)[number]['id']>('good')
  const [p, setP] = useState<TraceProgress>({ stage: 'building', samples: 0, of: 0, seconds: 0 })
  const [error, setError] = useState('')
  const view = useStore((s) => s.view)
  const time = useStore((s) => s.scene.time)
  // de día y por dentro una cámara abre más: afuera hay mucha más luz que adentro
  const [exposure, setExposure] = useState(view === 'walk' ? (time === 'day' ? 1.6 : 1.25) : 1.05)
  const exposureRef = useRef(exposure)
  exposureRef.current = exposure

  useEffect(() => {
    const get = live.get,
      env = live.env,
      el = canvas.current,
      top = still.current
    if (!get || !env || !el || !top) {
      setError('Abre primero una vista 3D.')
      return
    }
    const st = get()
    const cam = st.camera as THREE.PerspectiveCamera
    // misma proporción que la vista; hasta 1600 px de ancho para que termine en un tiempo razonable
    // y por fuera, recortada a la casa: sin el espacio que ocupan los paneles
    const { camera, aspect } = shotCamera(cam, st.size.width, st.size.height, view !== 'walk')
    const { samples, width: W } = QUALITY.find((q) => q.id === quality)!
    const width = Math.round(W / 2) * 2,
      height = Math.max(200, Math.round(W / aspect / 2) * 2)
    let gone = false
    setError('')
    setP({ stage: 'building', samples: 0, of: samples, seconds: 0 })
    // la vista en vivo deja de dibujar: la tarjeta de video queda para el trazador
    st.setFrameloop('never')
    // un respiro antes de empezar: si el componente se desmonta enseguida (modo estricto de React en desarrollo)
    // no se llega a crear un renderizador sobre el mismo lienzo
    new Promise((r) => setTimeout(r, 60))
      .then(() => (gone ? null : import('../lib/pathtrace')))
      .then((m) =>
        !m
          ? null
          : m.startTrace({
              canvas: el,
              still: top,
              scene: st.scene as never,
              camera: camera as never,
              env,
              width,
              height,
              samples,
              denoise: true,
              bounces: view === 'walk' ? 6 : 4,
              exposure: exposureRef.current,
              // las lámparas están calibradas para la vista en vivo, que casi no rebota luz; con todos los rebotes
              // de un cuarto cerrado la misma lámpara rinde más del doble
              lampGain: view === 'exterior' ? 0.55 : view === 'walk' ? 0.45 : 1,
              onProgress: (q) => {
                if (gone) return
                if (q.preview) stillExp.current = stillExp.current || exposureRef.current
                else stillExp.current = 0
                setP(q)
              },
            }),
      )
      .then((h) => {
        if (!h) return
        if (gone) h.stop()
        else handle.current = h
      })
      .catch((e: unknown) => {
        console.error('[render final]', e)
        if (!gone) setError('No se pudo iniciar el trazado de rayos en este equipo.')
      })
    return () => {
      gone = true
      handle.current?.stop()
      handle.current = null
      st.setFrameloop('demand')
      st.invalidate(3)
    }
  }, [quality])

  const save = async () => {
    const blob = await handle.current?.png()
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${name}-render-final.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  const frac = p.stage === 'done' ? 1 : p.of ? Math.min(1, p.samples / p.of) : 0
  const secs = Math.round(p.seconds)
  // va colgado del documento: la barra superior tiene desenfoque de fondo y eso encierra a los hijos fijos
  return createPortal(
    <div className="final" role="dialog" aria-label="Render final">
      <div className="final-stage">
        <canvas ref={canvas} />
        <canvas
          ref={still}
          className="final-still"
          style={{
            display: p.preview ? undefined : 'none',
            filter: p.preview && stillExp.current ? `brightness(${(exposure / stillExp.current).toFixed(2)})` : undefined,
          }}
        />
        {error && <p className="final-error">{error}</p>}
      </div>
      <footer className="final-bar">
        <div className="final-info">
          <b>
            <Sparkles size={15} />
            Render final
          </b>
          <span>
            {error
              ? 'Sin imagen'
              : p.preview && p.stage === 'denoising'
                ? 'Vista previa lista, afinando…'
                : p.stage === 'rendering'
                  ? `${p.preview ? 'Vista previa lista, afinando' : STAGE.rendering} · ${p.samples} de ${p.of} muestras · ${secs} s`
                  : p.stage === 'done'
                    ? `Listo · ${p.of} muestras · ${secs} s`
                    : STAGE[p.stage]}
          </span>
          <i>
            <u style={{ width: `${frac * 100}%` }} />
          </i>
        </div>
        <label className="final-exp" title="Exposición: aclara u oscurece la imagen sin volver a trazarla">
          Exposición
          <input
            type="range"
            min={0.4}
            max={3}
            step={0.05}
            value={exposure}
            onChange={(e) => {
              const v = +e.target.value
              setExposure(v)
              handle.current?.setExposure(v)
            }}
          />
        </label>
        <div className="seg">
          {QUALITY.map((q) => (
            <button key={q.id} className={quality === q.id ? 'on' : ''} onClick={() => setQuality(q.id)}>
              {q.name}
            </button>
          ))}
        </div>
        <button className="btn ghost" onClick={save} disabled={!!error || p.stage === 'building' || p.stage === 'compiling'}>
          <Download size={16} />
          Guardar PNG
        </button>
        <button className="btn primary" onClick={onClose}>
          <X size={16} />
          Cerrar
        </button>
      </footer>
    </div>,
    document.body,
  )
}
