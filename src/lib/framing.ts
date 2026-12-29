// Encuadre: la casa llena el hueco que dejan los paneles, medido en pantalla, no supuesto.
import * as THREE from 'three'

export type Area = { x: number; y: number; w: number; h: number }

/** hueco libre del lienzo entre los paneles, en px del propio lienzo */
export function freeArea(canvas: HTMLElement, compact: boolean): Area {
  const c = canvas.getBoundingClientRect()
  let l = c.left,
    r = c.right,
    t = c.top
  const b = c.bottom
  if (!compact) {
    const seen = (sel: string) => {
      const e = document.querySelector(sel)
      const q = e?.getBoundingClientRect()
      return e && q && q.width > 0 && getComputedStyle(e).visibility !== 'hidden' ? q : null
    }
    const L = seen('.editor .col-left'),
      R = seen('.editor .col-right'),
      T = seen('.editor .topbar'),
      Z = seen('.editor > .zoom-col')
    if (L) l = Math.max(l, L.right)
    if (Z && L) l = Math.max(l, Z.right)
    if (R) r = Math.min(r, R.left)
    if (T) t = Math.max(t, T.bottom)
  }
  // en una ventana muy angosta los paneles casi se tocan: mejor pasar por debajo de ellos
  if (r - l < 260) {
    l = c.left
    r = c.right
  }
  const pad = compact ? 18 : 22
  // la medida viene en px de pantalla; el lienzo puede estar escalado
  const k = canvas.clientWidth / Math.max(1, c.width)
  return { x: (l - c.left + pad) * k, y: (t - c.top + pad * 0.6) * k, w: (r - l - pad * 2) * k, h: Math.max(120, b - t - pad * 1.6) * k }
}

/** desplaza la proyección para que el punto al que se mira caiga en el centro del hueco */
export function offsetTo(cam: THREE.PerspectiveCamera, W: number, H: number, a: Area) {
  cam.setViewOffset(W, H, W / 2 - (a.x + a.w / 2), H / 2 - (a.y + a.h / 2), W, H)
}

/**
 * Distancia y centro exactos para que todos los puntos quepan en el hueco, mirando desde `dir`.
 * Cada punto da una cota lineal por lado; la solución es directa, sin tanteo.
 */
export function fitPoints(
  pts: THREE.Vector3[],
  dir: THREE.Vector3,
  fov: number,
  H: number,
  a: Area,
): { pos: THREE.Vector3; target: THREE.Vector3 } {
  const f = dir.clone().normalize()
  const right = new THREE.Vector3(0, 1, 0).cross(f)
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
  right.normalize()
  const up = f.clone().cross(right)
  const c = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3())
  const t = Math.tan((fov * Math.PI) / 360)
  const tx = (t * a.w) / H,
    ty = (t * a.h) / H
  let r0 = -1e9,
    l0 = -1e9,
    u0 = -1e9,
    d0 = -1e9
  const q = new THREE.Vector3()
  for (const p of pts) {
    q.subVectors(p, c)
    const x = q.dot(right),
      y = q.dot(up),
      z = q.dot(f)
    r0 = Math.max(r0, x + z * tx)
    l0 = Math.max(l0, -x + z * tx)
    u0 = Math.max(u0, y + z * ty)
    d0 = Math.max(d0, -y + z * ty)
  }
  const D = Math.min(170, Math.max((r0 + l0) / (2 * tx), (u0 + d0) / (2 * ty), 2))
  const target = c.addScaledVector(right, (r0 - l0) / 2).addScaledVector(up, (u0 - d0) / 2)
  return { pos: target.clone().addScaledVector(f, D), target }
}

/** lo último que se encuadró: el render final lo usa para recortar la imagen a la casa */
export const framed: { pts: THREE.Vector3[]; area: Area | null } = { pts: [], area: null }

/** cámara del render final: la misma toma, sin el espacio que ocupaban los paneles */
export function shotCamera(
  cam: THREE.PerspectiveCamera,
  W: number,
  H: number,
  crop: boolean,
): { camera: THREE.PerspectiveCamera; aspect: number } {
  const out = cam.clone()
  if (!crop || !framed.area) {
    out.clearViewOffset()
    return { camera: out, aspect: W / H }
  }
  const a = framed.area
  cam.updateMatrixWorld()
  const v = new THREE.Vector3()
  let x0 = 1e9,
    x1 = -1e9,
    y0 = 1e9,
    y1 = -1e9
  for (const p of framed.pts) {
    v.copy(p).project(cam)
    if (v.z > 1) continue
    const x = ((v.x + 1) / 2) * W,
      y = ((1 - v.y) / 2) * H
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  // si la persona se acercó, manda lo que tenía a la vista entre los paneles
  x0 = Math.max(x0, a.x)
  x1 = Math.min(x1, a.x + a.w)
  y0 = Math.max(y0, a.y)
  y1 = Math.min(y1, a.y + a.h)
  if (x1 - x0 < 40 || y1 - y0 < 40) {
    x0 = a.x
    x1 = a.x + a.w
    y0 = a.y
    y1 = a.y + a.h
  }
  let w = (x1 - x0) * 1.12,
    h = (y1 - y0) * 1.16
  const cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2
  // proporción de foto apaisada
  if (w / h < 1.5) w = h * 1.5
  else if (w / h > 1.78) h = w / 1.78
  const off = cam.view?.enabled ? cam.view : { offsetX: 0, offsetY: 0 }
  out.setViewOffset(W, H, off.offsetX + cx - w / 2, off.offsetY + cy - h / 2, w, h)
  out.updateMatrixWorld(true)
  return { camera: out, aspect: w / h }
}
