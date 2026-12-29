// Corte de muros de la maqueta. La obra se arma una sola vez, con los muros completos; cada vértice sabe
// de qué muro es y una textura de una fila dice a qué altura va cada uno. Bajar un muro es cambiar un número:
// se puede animar, no hay que rehacer la malla y no salta de golpe.
import * as THREE from 'three'
import type { MeshGroup } from '../engine'

/** altura a la que quedan los muros recortados */
export const LOW = Math.fround(0.12)

export class WallCut {
  readonly tex: THREE.DataTexture
  readonly cur: Float32Array
  readonly goal: Float32Array

  constructor(heights: number[]) {
    this.cur = new Float32Array(Math.max(1, heights.length))
    this.goal = new Float32Array(this.cur.length)
    heights.forEach((h, i) => (this.cur[i] = this.goal[i] = h))
    this.tex = new THREE.DataTexture(this.cur, this.cur.length, 1, THREE.RedFormat, THREE.FloatType)
    this.tex.needsUpdate = true
  }

  /** avanza la animación; devuelve si algo se movió */
  step(dt: number): boolean {
    let moved = false
    const k = 1 - Math.exp(-dt * 7)
    for (let i = 0; i < this.cur.length; i++) {
      const d = this.goal[i] - this.cur[i]
      if (d === 0) continue
      moved = true
      this.cur[i] = Math.abs(d) < 0.004 ? this.goal[i] : this.cur[i] + d * k
    }
    if (moved) this.tex.needsUpdate = true
    return moved
  }

  snap() {
    this.cur.set(this.goal)
    this.tex.needsUpdate = true
  }

  dispose() {
    this.tex.dispose()
  }
}

/** escribe en la geometría de qué muro es cada vértice (tramos [muro, primer vértice, cuántos] del motor) */
export function tagWalls(geo: THREE.BufferGeometry, owners: MeshGroup['owners'], cap = false) {
  const n = geo.getAttribute('position').count
  let a = geo.getAttribute('aWall') as THREE.BufferAttribute | undefined
  if (!a || a.count !== n) geo.setAttribute('aWall', (a = new THREE.BufferAttribute(new Float32Array(n), 1)))
  const d = a.array as Float32Array
  for (let i = 0; i < owners.length; i += 3) d.fill(owners[i], owners[i + 1], owners[i + 1] + owners[i + 2])
  a.needsUpdate = true
  if (!cap) return
  // la tapa se aplana: si sus caras de arriba y de abajo tienen alturas distintas, en los últimos milímetros
  // una se esconde antes que la otra y la tapa se estira hasta el piso como un telón negro, por un cuadro
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < owners.length; i += 3) {
    const from = owners[i + 1],
      to = from + owners[i + 2]
    let y = Infinity
    for (let k = from; k < to; k++) y = Math.min(y, pos.getY(k))
    for (let k = from; k < to; k++) pos.setY(k, y)
  }
  pos.needsUpdate = true
}

const HEAD = 'attribute float aWall;\nuniform highp sampler2D uCut;\n'
const BODY = `#include <begin_vertex>
  float hCut = texelFetch( uCut, ivec2( int( aWall + 0.5 ), 0 ), 0 ).r;`
/** lo que pasa de la altura de corte se aplasta contra ella: queda un muro más bajo, no uno hueco */
const CLAMP = '\n  transformed.y = min( transformed.y, hCut );'
/** la tapa sigue al corte; con el muro completo se colapsa a un punto, que no dibuja nada */
const CAP = '\n  transformed = hCut < position.y - 0.03 ? vec3( position.x, hCut + 0.006, position.z ) : vec3( 0.0 );'

function patch<T extends THREE.Material>(m: T, cut: WallCut, cap: boolean, prev?: THREE.Material): T {
  m.onBeforeCompile = (sh, gl) => {
    prev?.onBeforeCompile(sh, gl)
    sh.uniforms.uCut = { value: cut.tex }
    sh.vertexShader = HEAD + sh.vertexShader.replace('#include <begin_vertex>', BODY + (cap ? CAP : CLAMP))
  }
  m.customProgramCacheKey = () => (prev ? prev.customProgramCacheKey() : '') + (cap ? '|tapa' : '|corte')
  return m
}

/** copia de un material que respeta el corte */
export function cutMaterial(base: THREE.Material, cut: WallCut, cap: boolean): THREE.Material {
  return patch(base.clone(), cut, cap, base)
}

/** materiales de sombra con el mismo corte: un muro abajo deja pasar la luz */
export function cutShadow(cut: WallCut): { depth: THREE.MeshDepthMaterial; distance: THREE.MeshDistanceMaterial } {
  return {
    depth: patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), cut, false),
    distance: patch(new THREE.MeshDistanceMaterial(), cut, false),
  }
}

/** para el render final, que no corre este shader: la misma geometría ya recortada */
export function bakeCut(geo: THREE.BufferGeometry, heights: Float32Array, cap: boolean) {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const wall = geo.getAttribute('aWall') as THREE.BufferAttribute | undefined
  if (!wall) return
  for (let i = 0; i < pos.count; i++) {
    const h = heights[wall.getX(i)] ?? 99
    const y = pos.getY(i)
    if (!cap) pos.setY(i, Math.min(y, h))
    else if (h < y - 0.03) pos.setY(i, h + 0.006)
    else pos.setXYZ(i, 0, 0, 0)
  }
  geo.deleteAttribute('aWall')
}
