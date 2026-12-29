// Trabajador del horneado de luz: cada uno carga el motor en Rust y calcula tramos sueltos de puntos.
import init, { Baker, clean_light } from '../engine/pkg/habita_engine.js'

export type BakeScene = {
  tris: Float32Array
  albedo: Float32Array
  flags: Uint8Array
  sky: Float32Array
  inside: Uint8Array
  cfg: string
  chart: Uint32Array
  map: Float32Array
  w: number
}
export type BakeJob =
  | { t: 'scene'; run: number; scene: BakeScene }
  | { t: 'light'; sh: Float32Array; n: Uint32Array; min: Float32Array; max: Float32Array; px: Float32Array }
  | { t: 'texels' | 'probes'; run: number; id: number; pts: Float32Array; spp: number; seed: number }
  | { t: 'clean'; run: number; id: number; px: Float32Array; mask: Uint32Array; w: number; passes: number }
export type BakeReply = { run: number; id: number; out?: Float32Array; error?: string }

const ready = init()
let baker: Baker | null = null
const post = (m: BakeReply, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move)

self.onmessage = async (e: MessageEvent<BakeJob>) => {
  const j = e.data
  try {
    await ready
    if (j.t === 'scene') {
      baker?.free()
      baker = null
      const s = j.scene
      baker = new Baker(s.tris, s.albedo, s.flags, s.sky, s.inside, s.cfg)
      baker.set_charts(s.chart, s.map, s.w)
      return post({ run: j.run, id: -1 })
    }
    // luz de la vuelta anterior; no se contesta
    if (j.t === 'light') return baker?.set_light(j.sh, j.n, j.min, j.max, j.px)
    if (j.t === 'clean') {
      const out = clean_light(j.px, j.mask, j.w, j.passes)
      return post({ run: j.run, id: j.id, out }, [out.buffer])
    }
    if (!baker) throw new Error('sin escena')
    const out = j.t === 'texels' ? baker.texels(j.pts, j.spp, j.seed) : baker.probes(j.pts, j.spp, j.seed)
    post({ run: j.run, id: j.id, out }, [out.buffer])
  } catch (err) {
    if (j.t !== 'light') post({ run: j.run, id: 'id' in j ? j.id : -1, error: String(err) })
  }
}
