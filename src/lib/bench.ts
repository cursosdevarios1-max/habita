// Solo en desarrollo: cuánto cuesta dibujar un cuadro, sin depender del ritmo de la pantalla.
// Dibuja a mano y espera a la tarjeta de video, así sirve aunque la ventana esté tapada.
import { live } from './live'

export async function bench(frames = 30, turn = 0.01) {
  const st = live.get!()
  const gl = st.gl.getContext() as WebGL2RenderingContext
  const px = new Uint8Array(4)
  const mode = st.frameloop
  st.setFrameloop('never')
  const c = st.controls as unknown as { target: { x: number; z: number }; update: () => void } | null
  const cam = st.camera
  const ts: number[] = []
  const info = st.gl.info
  info.autoReset = false
  let t = st.clock.elapsedTime
  for (let i = 0; i < frames + 5; i++) {
    if (c && turn) {
      const x = cam.position.x - c.target.x,
        z = cam.position.z - c.target.z
      cam.position.x = c.target.x + x * Math.cos(turn) - z * Math.sin(turn)
      cam.position.z = c.target.z + x * Math.sin(turn) + z * Math.cos(turn)
      c.update()
    }
    info.reset()
    const t0 = performance.now()
    t += 1 / 60
    st.advance(t, true)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    if (i >= 5) ts.push(performance.now() - t0)
    if (i % 10 === 9) await new Promise((r) => setTimeout(r))
  }
  const out = { calls: info.render.calls, tris: info.render.triangles, geos: info.memory.geometries, programs: info.programs?.length }
  info.autoReset = true
  st.setFrameloop(mode)
  ts.sort((a, b) => a - b)
  return {
    ms: +ts[ts.length >> 1].toFixed(1),
    p95: +ts[Math.floor(ts.length * 0.95)].toFixed(1),
    dpr: +st.gl.getPixelRatio().toFixed(2),
    ...out,
  }
}

/**
 * Busca parpadeos al girar: píxeles que saltan y regresan entre tres cuadros seguidos.
 * `media` es el titileo de fondo; los `hits` son cuadros sueltos en los que cambia mucho a la vez.
 */
export async function flicker(n = 200, step = 0.01, limit = 900) {
  const st = live.get!()
  const w = 320,
    h = 200
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const x = c.getContext('2d', { willReadFrequently: true })!
  const cam = st.camera
  const o = st.controls as unknown as { target: { x: number; z: number }; update: () => void }
  const diag = (window as unknown as { __diag?: { k: string }[] }).__diag ?? []
  st.setFrameloop('never')
  let t = st.clock.elapsedTime
  let a: Float32Array | null = null,
    b: Float32Array | null = null
  const tot: number[] = [],
    lum: number[] = [],
    hits: unknown[] = []
  for (let i = 0; i < n; i++) {
    const X = cam.position.x - o.target.x,
      Z = cam.position.z - o.target.z
    cam.position.x = o.target.x + X * Math.cos(step) - Z * Math.sin(step)
    cam.position.z = o.target.z + X * Math.sin(step) + Z * Math.cos(step)
    o.update()
    t += 1 / 60
    const e0 = diag.length
    st.advance(t, true)
    x.fillStyle = '#000'
    x.fillRect(0, 0, w, h)
    x.drawImage(st.gl.domElement, 0, 0, w, h)
    const d = x.getImageData(0, 0, w, h).data
    const g = new Float32Array(w * h)
    let sum = 0
    for (let k = 0; k < g.length; k++) sum += g[k] = (d[k * 4] + d[k * 4 + 1] + d[k * 4 + 2]) / 3
    lum.push(sum / g.length)
    if (a && b) {
      let s = 0
      for (let k = 0; k < g.length; k++) {
        const p = b[k] - a[k],
          q = b[k] - g[k]
        if (Math.abs(p) > 10 && Math.abs(q) > 10 && p * q > 0) s++
      }
      tot.push(s)
      if (s > limit)
        hits.push([
          i - 1,
          s,
          +lum[i - 1].toFixed(1),
          diag
            .slice(e0)
            .map((e) => e.k)
            .join(),
        ])
    }
    a = b
    b = g
    if (i % 10 === 9) await new Promise((r) => setTimeout(r))
  }
  st.setFrameloop('demand')
  let jump = 0
  for (let i = 1; i < lum.length; i++) jump = Math.max(jump, Math.abs(lum[i] - lum[i - 1]))
  return {
    media: Math.round(tot.reduce((p, q) => p + q, 0) / tot.length),
    max: Math.max(...tot),
    saltoLuz: +jump.toFixed(2),
    destellos: hits.length,
    hits: hits.slice(0, 10),
  }
}
