// Render final: la vista actual trazada con rayos (three-gpu-pathtracer, sobre WebGPU).
// Se carga aparte, solo cuando se pide: trae el renderizador WebGPU de three.
//
// La escena en vivo no se toca. Se arma una copia plana con lo que el trazador entiende:
// mallas con material estándar, el sol, las lámparas y el entorno como imagen equirectangular.
import * as THREE from 'three/webgpu'
import { initUNetFromURL } from 'oidn-webgpu'
import { OIDNDenoiser, WebGPUPathTracer } from 'three-gpu-pathtracer/webgpu'
import { bakeCut } from './cut'
import { log } from './diag'
import type { EnvSpec, LiveEnv } from './live'

export type TraceProgress = {
  stage: 'building' | 'compiling' | 'rendering' | 'denoising' | 'done'
  samples: number
  of: number
  seconds: number
  /** ya hay una imagen limpia a la vista, aunque se siga afinando */ preview?: boolean
}
export type TraceOptions = {
  canvas: HTMLCanvasElement
  /** aquí se copia cada versión limpia mientras debajo se sigue trazando */
  still: HTMLCanvasElement
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  env: LiveEnv
  width: number
  height: number
  samples: number
  /** exposición de la cámara; se puede cambiar después sin volver a trazar */
  exposure: number
  /** limpia el grano al terminar con Open Image Denoise */
  denoise: boolean
  /** rebotes de luz: afuera bastan pocos, un cuarto cerrado pide más */
  bounces: number
  /** las lámparas se calibraron para la vista en vivo, sin rebotes; aquí cada una rinde más */
  lampGain: number
  onProgress: (p: TraceProgress) => void
}
export type TraceHandle = { stop: () => void; png: () => Promise<Blob | null>; setExposure: (v: number) => void }

type DevWindow = { __trace?: unknown; __tracePng?: () => Promise<Blob | null> }

export const canTrace = () => typeof navigator !== 'undefined' && 'gpu' in navigator

/** las mismas UV en metros que calcula el parche `boxUv` en el shader, escritas en la geometría */
function bakeBoxUv(src: THREE.BufferGeometry, world: THREE.Matrix4, tile: number, grain: boolean): THREE.BufferGeometry {
  const g = src.clone()
  const pos = g.attributes.position,
    nor = g.attributes.normal
  const e = world.elements
  const sx = Math.hypot(e[0], e[1], e[2]),
    sy = Math.hypot(e[4], e[5], e[6]),
    sz = Math.hypot(e[8], e[9], e[10])
  const ou = e[12] * 0.613 + e[13] * 0.371,
    ov = e[14] * 0.613 + e[13] * 0.371
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i) * sx,
      py = pos.getY(i) * sy,
      pz = pos.getZ(i) * sz
    const nx = Math.abs(nor.getX(i)),
      ny = Math.abs(nor.getY(i)),
      nz = Math.abs(nor.getZ(i))
    let u: number, v: number, du: number, dv: number
    if (ny > nx && ny > nz) {
      u = px
      v = pz
      du = sx
      dv = sz
    } else if (nx > nz) {
      u = pz
      v = py
      du = sz
      dv = sy
    } else {
      u = px
      v = py
      du = sx
      dv = sy
    }
    if (grain && dv > du * 1.5) [u, v] = [v, u]
    uv[i * 2] = u / tile + ou
    uv[i * 2 + 1] = v / tile + ov
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

const STUDIO_GAIN = 2.2
/** el hueco de la alberca en la maqueta mide 13 cm; el color del agua simula el resto de la profundidad */
const POOL_DEPTH = 0.125
const POOL_FLOOR = new THREE.Material()

const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap'] as const

/**
 * Vidrio de pared delgada: refleja según el ángulo y deja pasar la luz sin desviarla.
 * El trazador no deja pasar el sol a través de un material transmisivo, solo a través de uno con opacidad;
 * por eso cuatro de cada cinco rayos cruzan de largo y el quinto se topa con el vidrio. El índice alto
 * compensa: con tan pocos rayos tocándolo, el reflejo queda como el de un vidrio real.
 */
function glassMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: '#f2f8f7',
    roughness: 0,
    metalness: 0,
    transmission: 1,
    ior: 2.4,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
  })
}

/** agua con volumen: refracta y se tiñe con la profundidad, así el fondo se ve a través */
function waterMaterial(m: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const o = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.02,
    metalness: 0,
    transmission: 1,
    ior: 1.33,
    thickness: 1,
    attenuationColor: new THREE.Color('#49c4d8'),
    attenuationDistance: 0.4,
    side: THREE.DoubleSide,
  })
  if (m.normalMap) {
    if (m.normalMap.matrixAutoUpdate) m.normalMap.updateMatrix()
    o.normalMap = m.normalMap
    o.normalScale.copy(m.normalScale)
  }
  return o
}

/**
 * Pasto para el trazado. El trazador muestrea las texturas sin suavizarlas con la distancia, y la del pasto,
 * repetida 130 veces, salía en franjas. Aquí va de un solo tono con manchones suaves pintados en los vértices,
 * que es como se ve un jardín desde la altura de una maqueta.
 */
/** tono del horizonte, en múltiplos del verde base del pasto */
const HAZE = [4.2, 2.5, 10.5]

function lawnMesh(src: THREE.Mesh): THREE.Mesh {
  const box = new THREE.Box3().setFromObject(src)
  const R = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2
  const cx = (box.min.x + box.max.x) / 2,
    cz = (box.min.z + box.max.z) / 2
  const g = new THREE.RingGeometry(0, 1, 128, 72)
  g.rotateX(-Math.PI / 2)
  const pos = g.attributes.position
  const col = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x0 = pos.getX(i),
      z0 = pos.getZ(i)
    const t = Math.hypot(x0, z0)
    const k = t > 0 ? (R * t * t * t) / t : 0
    const x = x0 * k,
      z = z0 * k
    pos.setXYZ(i, x, 0, z)
    const wx = x + cx,
      wz = z + cz
    const a = 0.5 + 0.5 * Math.sin(wx * 0.23 + 1.3 * Math.sin(wz * 0.17)) * Math.cos(wz * 0.21 + 1.1 * Math.sin(wx * 0.13))
    const b = 0.5 + 0.5 * Math.sin(wx * 0.71 + 2.1) * Math.sin(wz * 0.63 + 0.7)
    const f = a * 0.7 + b * 0.3
    // lejos, el pasto se va hacia el tono del horizonte, como lo hace el aire en una foto
    const r = Math.hypot(x, z)
    const h = Math.min(1, Math.max(0, (r - 45) / 190)) ** 1.3 * 0.8
    col[i * 3] = (0.62 + 0.62 * f) * (1 - h) + HAZE[0] * h
    col[i * 3 + 1] = (0.74 + 0.4 * f) * (1 - h) + HAZE[1] * h
    col[i * 3 + 2] = (0.7 + 0.36 * f) * (1 - h) + HAZE[2] * h
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const m = new THREE.MeshStandardMaterial({ color: '#4c6e36', roughness: 1, metalness: 0, vertexColors: true })
  const lawn = new THREE.Mesh(g, m)
  lawn.position.set(cx, box.max.y, cz)
  lawn.updateMatrixWorld(true)
  return lawn
}

/** copia limpia del material: sin parches de shader, que el trazador no ejecuta */
function plainMaterial(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  if (m.userData.trace === 'glass') return glassMaterial()
  if (m.userData.trace === 'water') return waterMaterial(m)
  const o = new THREE.MeshStandardMaterial()
  o.color.copy(m.color)
  o.roughness = m.roughness
  o.metalness = m.metalness
  o.emissive.copy(m.emissive)
  o.emissiveIntensity = m.emissiveIntensity
  o.normalScale.copy(m.normalScale)
  o.opacity = m.opacity
  o.transparent = m.transparent
  o.alphaTest = m.alphaTest
  o.side = m.side
  o.vertexColors = m.vertexColors
  for (const k of MAPS) {
    const t = m[k]
    if (t) {
      if (t.matrixAutoUpdate) t.updateMatrix()
      o[k] = t
    }
  }
  return o
}

/** radio aparente del sol (algo mayor que el real, como con bruma ligera) y en cuántas luces se reparte */
const SUN_SIZE = 0.012,
  SUN_PARTS = 7
const LAMP_PARTS = 3

type Built = { scene: THREE.Scene; dispose: () => void; meshes: number; tris: number }

function buildScene(src: THREE.Scene, lampGain: number): Built {
  const out = new THREE.Scene()
  const mats = new Map<THREE.Material, THREE.MeshStandardMaterial>()
  const geos = new Map<THREE.BufferGeometry, THREE.BufferGeometry>()
  const own: THREE.BufferGeometry[] = []
  let meshes = 0,
    tris = 0
  src.updateMatrixWorld(true)
  src.traverseVisible((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh) {
      const m = mesh.material as THREE.MeshStandardMaterial
      // rótulos, halos, sombras pintadas y el cielo de fondo son materiales básicos: aquí la luz es de verdad
      if (Array.isArray(m) || !m.isMeshStandardMaterial || !m.visible || m.opacity <= 0) return
      const src = mesh.geometry
      if (!src.attributes.position || !src.attributes.normal) return
      if (m.userData.trace === 'lawn') {
        const lawn = lawnMesh(mesh)
        own.push(lawn.geometry)
        mats.set(lawn.material as THREE.Material, lawn.material as THREE.MeshStandardMaterial)
        out.add(lawn)
        meshes++
        return
      }
      let mat = mats.get(m)
      if (!mat) mats.set(m, (mat = plainMaterial(m)))
      const box = m.userData.boxUv as { tile: number; grain: boolean } | undefined
      let geo: THREE.BufferGeometry
      const cut = mesh.userData.cut as Float32Array | undefined
      if (cut) {
        geo = src.clone()
        bakeCut(geo as never, cut, !!mesh.userData.cap)
        own.push(geo)
      } else if (box) {
        geo = bakeBoxUv(src, mesh.matrixWorld, box.tile, box.grain)
        own.push(geo)
      } else {
        // copia: el trazador le agrega tangentes y su árbol de aceleración, y eso no debe llegar a la vista en vivo
        let g = geos.get(src)
        if (!g) {
          geos.set(src, (g = src.clone()))
          own.push(g)
        }
        geo = g
      }
      const inst = mesh as unknown as THREE.InstancedMesh
      const n = inst.isInstancedMesh ? inst.count : 1
      for (let i = 0; i < n; i++) {
        const c = new THREE.Mesh(geo, mat)
        c.matrixAutoUpdate = false
        c.matrix.copy(mesh.matrixWorld)
        if (inst.isInstancedMesh) c.matrix.multiply(new THREE.Matrix4().fromArray(inst.instanceMatrix.array, i * 16))
        out.add(c)
      }
      if (m.userData.trace === 'water') {
        // fondo claro bajo el agua: sin él se vería el terreno
        const b = new THREE.Box3().setFromObject(mesh)
        const fg = new THREE.PlaneGeometry(b.max.x - b.min.x, b.max.z - b.min.z)
        fg.rotateX(-Math.PI / 2)
        own.push(fg)
        let fm = mats.get(POOL_FLOOR)
        if (!fm) mats.set(POOL_FLOOR, (fm = new THREE.MeshStandardMaterial({ color: '#e9f4f3', roughness: 0.55 })))
        const floor = new THREE.Mesh(fg, fm)
        floor.position.set((b.min.x + b.max.x) / 2, b.min.y - POOL_DEPTH, (b.min.z + b.max.z) / 2)
        out.add(floor)
      }
      meshes++
      tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3
      return
    }
    const sun = o as THREE.DirectionalLight
    if (sun.isDirectionalLight) {
      // el sol no es un punto: repartido en un disco pequeño, la sombra nace nítida y se difumina al alejarse
      const at = new THREE.Vector3().setFromMatrixPosition(sun.matrixWorld)
      const to = new THREE.Vector3().setFromMatrixPosition(sun.target.matrixWorld)
      const dir = at.clone().sub(to)
      const R = dir.length() * SUN_SIZE
      const u = new THREE.Vector3(0, 1, 0).cross(dir).normalize(),
        v = dir.clone().cross(u).normalize()
      for (let i = 0; i < SUN_PARTS; i++) {
        const l = new THREE.DirectionalLight(sun.color, sun.intensity / SUN_PARTS)
        const r = R * Math.sqrt((i + 0.5) / SUN_PARTS),
          t = i * 2.39996
        l.position
          .copy(at)
          .addScaledVector(u, r * Math.cos(t))
          .addScaledVector(v, r * Math.sin(t))
        l.target.position.copy(to)
        out.add(l, l.target)
      }
      return
    }
    // en el recorrido las lámparas ya van horneadas y no existen como luces: vienen anotadas en un objeto vacío
    const noted = o.userData.lamp as { color: string; intensity: number; distance: number; decay: number } | undefined
    const lamp = (
      noted
        ? Object.assign(new THREE.PointLight(noted.color, noted.intensity, noted.distance, noted.decay), { matrixWorld: o.matrixWorld })
        : o
    ) as THREE.PointLight
    if (lamp.isPointLight && lamp.intensity > 0) {
      for (let i = 0; i < LAMP_PARTS; i++) {
        const l = new THREE.PointLight(lamp.color, (lamp.intensity * lampGain) / LAMP_PARTS, lamp.distance, lamp.decay)
        l.position.setFromMatrixPosition(lamp.matrixWorld)
        const t = (i / LAMP_PARTS) * Math.PI * 2
        l.position.x += Math.cos(t) * 0.09
        l.position.z += Math.sin(t) * 0.09
        out.add(l)
      }
    }
  })
  out.updateMatrixWorld(true)
  return {
    scene: out,
    meshes,
    tris: Math.round(tris),
    dispose: () => {
      for (const g of own) g.dispose()
      for (const m of mats.values()) m.dispose()
    },
  }
}

/** el entorno generado (degradado y paneles de luz) como imagen equirectangular HDR */
function specEquirect(spec: EnvSpec, withPanels = true): THREE.DataTexture {
  const W = 512,
    H = 256
  const data = new Uint16Array(W * H * 4)
  const [top, mid, hor, low] = spec.cols.map((c) => new THREE.Color(c))
  const panels = (withPanels ? spec.panels : []).map((p) => {
    const at = new THREE.Vector3(...p.pos)
    const n = at.clone().normalize()
    // mismos ejes que deja `lookAt(0, 0, 0)` en un plano
    const right = new THREE.Vector3(0, 1, 0).cross(n).normalize()
    const up = n.clone().cross(right)
    return { n, right, up, d: at.length(), hw: p.w / 2, hh: p.h / 2, color: new THREE.Color(p.color).multiplyScalar(p.power) }
  })
  const c = new THREE.Color(),
    dir = new THREE.Vector3(),
    hit = new THREE.Vector3()
  const one = THREE.DataUtils.toHalfFloat(1)
  for (let j = 0; j < H; j++) {
    const lat = ((j + 0.5) / H - 0.5) * Math.PI
    for (let i = 0; i < W; i++) {
      const phi = ((i + 0.5) / W - 0.5) * Math.PI * 2
      dir.set(Math.cos(lat) * Math.cos(phi), Math.sin(lat), Math.cos(lat) * Math.sin(phi))
      const h = dir.y
      if (h >= 0.28) c.copy(mid).lerp(top, Math.min(1, (h - 0.28) / 0.6))
      else if (h >= 0) c.copy(hor).lerp(mid, Math.pow(h / 0.28, 0.8))
      else c.copy(hor).lerp(low, Math.min(1, -h * 6))
      c.multiplyScalar(spec.k)
      for (const p of panels) {
        const cos = dir.dot(p.n)
        if (cos <= 0.01) continue
        hit
          .copy(dir)
          .multiplyScalar(p.d / cos)
          .addScaledVector(p.n, -p.d)
        if (Math.abs(hit.dot(p.right)) <= p.hw && Math.abs(hit.dot(p.up)) <= p.hh) c.copy(p.color)
      }
      const k = (j * W + i) * 4
      data[k] = THREE.DataUtils.toHalfFloat(Math.min(c.r, 60000))
      data[k + 1] = THREE.DataUtils.toHalfFloat(Math.min(c.g, 60000))
      data[k + 2] = THREE.DataUtils.toHalfFloat(Math.min(c.b, 60000))
      data[k + 3] = one
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType)
  t.mapping = THREE.EquirectangularReflectionMapping
  t.colorSpace = THREE.LinearSRGBColorSpace
  t.minFilter = THREE.LinearFilter
  t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

/**
 * Piso del estudio. En la vista en vivo la maqueta flota sobre un fondo con un halo pintado;
 * aquí hay un piso de verdad que recibe la sombra de la casa y la luz que sale por las ventanas.
 */
function studioFloor(scene: THREE.Scene, dark: boolean): () => void {
  const box = new THREE.Box3().setFromObject(scene)
  if (box.isEmpty()) return () => {}
  const R = 240
  const reach = Math.max(16, Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) * 0.8)
  const g = new THREE.RingGeometry(0, 1, 96, 56)
  g.rotateX(-Math.PI / 2)
  // anillos apretados cerca de la casa y sueltos lejos; el piso se apaga con la distancia hasta fundirse
  // con el fondo, como un ciclorama: así no se ve el borde ni una línea de horizonte
  const pos = g.attributes.position
  const col = new Float32Array(pos.count * 3)
  const far = dark ? 0.14 : 0.9
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i)
    const t = Math.hypot(x, z)
    const r = R * t * t * t
    const k = t > 0 ? r / t : 0
    pos.setXYZ(i, x * k, 0, z * k)
    const f = far + (1 - far) * Math.exp(-Math.pow(r / reach, 1.7))
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = f
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const m = new THREE.MeshStandardMaterial({
    color: dark ? '#2b2d34' : '#d9dce6',
    roughness: dark ? 0.4 : 0.7,
    metalness: 0,
    vertexColors: true,
  })
  const floor = new THREE.Mesh(g, m)
  floor.position.set((box.min.x + box.max.x) / 2, box.min.y - 0.002, (box.min.z + box.max.z) / 2)
  floor.updateMatrixWorld(true)
  scene.add(floor)
  return () => {
    g.dispose()
    m.dispose()
  }
}

function applyEnv(scene: THREE.Scene, env: LiveEnv): () => void {
  const made: THREE.Texture[] = []
  if (env.real) {
    const hdr = env.real.hdr
    hdr.mapping = THREE.EquirectangularReflectionMapping
    scene.environment = hdr
    scene.environmentRotation.set(0, env.turn, 0)
    const bg = env.real.bg
    bg.mapping = THREE.EquirectangularReflectionMapping
    scene.background = bg
    scene.backgroundRotation.set(0, env.turn, 0)
    scene.backgroundIntensity = env.bgGain
  } else {
    const light = specEquirect(env.spec)
    made.push(light)
    scene.environment = light
    if (env.sky) scene.background = light
    else {
      // sin cielo, de fondo va el mismo degradado del estudio pero sin las cajas de luz
      const back = specEquirect(env.spec, false)
      made.push(back)
      scene.background = back
      // el fondo de la vista en vivo no pasa por la curva de tono; aquí sí, y esa curva hunde los oscuros
      scene.backgroundIntensity = env.dark ? 2.6 : 1
    }
  }
  // la vista en vivo suma una luz de cielo pareja y resplandor que aquí no existen;
  // las cajas de luz del estudio lo compensan para que la maqueta quede igual de clara
  scene.environmentIntensity = env.intensity * (env.real ? 1 : STUDIO_GAIN)
  return () => made.forEach((t) => t.dispose())
}

export async function startTrace(o: TraceOptions): Promise<TraceHandle> {
  const t0 = performance.now()
  let preview = false
  const report = (stage: TraceProgress['stage'], samples = 0) =>
    o.onProgress({ stage, samples, of: o.samples, seconds: (performance.now() - t0) / 1000, preview })
  report('building')
  const renderer = new THREE.WebGPURenderer({ canvas: o.canvas, antialias: false, alpha: false, trackTimestamp: true })
  await renderer.init()
  renderer.setPixelRatio(1)
  renderer.setSize(o.width, o.height, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = o.exposure

  const built = buildScene(o.scene, o.lampGain)
  const freeFloor = o.env.sky ? () => {} : studioFloor(built.scene, o.env.dark)
  const freeEnv = applyEnv(built.scene, o.env)
  const camera = o.camera.clone()
  // el recorte y la proporción ya vienen puestos en la cámara (ver `shotCamera`)
  camera.updateProjectionMatrix()
  o.camera.updateMatrixWorld()
  camera.matrixWorld.copy(o.camera.matrixWorld)
  camera.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale)
  camera.updateMatrixWorld(true)

  const tracer = new WebGPUPathTracer(renderer)
  tracer.maxBounces = o.bounces
  // por etapas: con pocas muestras limpias ya hay una imagen presentable en segundos; luego se afina
  const steps = o.denoise ? [8, 32].filter((n) => n < o.samples * 0.4) : []
  steps.push(o.samples)
  tracer.maxSamples = steps[0]
  // los reflejos de una lámpara en superficies brillantes saltan como puntos blancos: se acotan
  tracer.clampIndirect = 12
  // es una imagen fija: no hace falta que el lienzo vaya fluido. Con 16 ms por cuadro (el valor de fábrica)
  // la tarjeta pasa casi todo el tiempo esperando; con 80 ms rinde unas diez veces más muestras por segundo.
  tracer.targetFrameTime = 80
  if (import.meta.env.DEV) (window as unknown as DevWindow).__trace = tracer
  let denoiser: OIDNDenoiser | null = null
  if (o.denoise) {
    denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: `${import.meta.env.BASE_URL}oidn/rt_hdr_alb_nrm.tza` })
    // si los pesos no cargan, queda la imagen trazada tal cual
    denoiser.addEventListener('error', (e) => console.warn('[render final] sin limpieza de ruido:', e.error))
    tracer.setDenoiser(denoiser)
  }
  let stopped = false
  let raf = 0
  let timer = 0
  let done = false
  tracer.addEventListener('progress', (e) => {
    // la limpieza intermedia no se anuncia: la imagen de arriba ya se ve terminada
    if (stopped || done) return
    report(e.stage, e.samples ? Math.floor(e.samples.avg) : 0)
  })
  tracer.addEventListener('complete', () => {
    if (stopped || done) return
    log('render final', { muestras: steps[0], s: +((performance.now() - t0) / 1000).toFixed(1), px: `${o.width}x${o.height}` })
    if (steps.length > 1) {
      // el evento llega con la imagen recién pintada, y el lienzo de WebGPU solo la conserva durante esta tarea
      o.still.width = o.width
      o.still.height = o.height
      o.still.getContext('2d')!.drawImage(o.canvas, 0, 0)
      preview = true
      const at = steps.shift()!
      tracer.maxSamples = steps[0]
      report('rendering', at)
      return
    }
    done = true
    preview = false
    report('done', o.samples)
  })
  await tracer.setScene(built.scene, camera)
  // con la pestaña a la vista manda el cuadro de animación; si queda oculta, el navegador deja de darlos
  // y un temporizador mantiene el trazado avanzando, más despacio
  const loop = () => {
    cancelAnimationFrame(raf)
    clearTimeout(timer)
    if (stopped) return
    tracer.renderSample()
    // terminado, solo se repinta de vez en cuando para que el lienzo no pierda la imagen
    if (!done) raf = requestAnimationFrame(loop)
    timer = window.setTimeout(loop, done ? 600 : 110)
  }
  if (!stopped) loop()

  const handle: TraceHandle = {
    stop: () => {
      stopped = true
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      tracer.dispose()
      denoiser?.dispose()
      built.dispose()
      freeFloor()
      freeEnv()
      void renderer.dispose()
    },
    // la imagen se acumula sin curva de tono: cambiar la exposición solo vuelve a pintarla
    setExposure: (v) => {
      if (stopped) return
      renderer.toneMappingExposure = v
      tracer.renderSample()
    },
    // el lienzo de WebGPU solo conserva la imagen durante la tarea en que se dibuja: se pinta y se lee en el acto
    png: () =>
      new Promise((res) => {
        if (stopped) return res(null)
        tracer.renderSample()
        o.canvas.toBlob((b) => res(b), 'image/png')
      }),
  }
  if (import.meta.env.DEV) (window as unknown as DevWindow).__tracePng = handle.png
  return handle
}
