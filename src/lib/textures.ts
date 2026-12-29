// Texturas de piso generadas en canvas (sin archivos externos).
import * as THREE from 'three'
import { normalMap } from '../engine'
import { FLOORS } from './catalog'

export type Surf = { tex: THREE.Texture; size: number; normal: THREE.Texture }
const cache = new Map<string, Surf>()

/** Mapa de normales a partir de la luminancia de un canvas: lo oscuro (juntas, vetas) queda hundido. */
export function normalFromCanvas(src: HTMLCanvasElement, strength = 2): THREE.CanvasTexture {
  const S = src.width
  const d = src.getContext('2d')!.getImageData(0, 0, S, S).data
  // el filtro corre en el motor (Rust); el bucle de abajo solo queda como respaldo
  const fast = normalMap(new Uint8Array(d.buffer, d.byteOffset, d.byteLength), S, S, strength)
  if (fast) {
    const out = document.createElement('canvas')
    out.width = out.height = S
    const octx = out.getContext('2d')!
    const img = octx.createImageData(S, S)
    img.data.set(fast)
    octx.putImageData(img, 0, 0)
    const tex = new THREE.CanvasTexture(out)
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = 8
    return tex
  }
  const h = new Float32Array(S * S)
  for (let i = 0; i < S * S; i++) h[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255
  const out = document.createElement('canvas')
  out.width = out.height = S
  const octx = out.getContext('2d')!
  const img = octx.createImageData(S, S)
  const at = (x: number, y: number) => h[((y + S) % S) * S + ((x + S) % S)]
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // Sobel suavizado; el canvas tiene la y hacia abajo y la textura la v hacia arriba
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2 + at(x + 1, y - 1) - at(x - 1, y - 1) + at(x + 1, y + 1) - at(x - 1, y + 1)
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2 + at(x - 1, y + 1) - at(x - 1, y - 1) + at(x + 1, y + 1) - at(x + 1, y - 1)
      let nx = -dx * strength,
        ny = dy * strength
      const l = Math.hypot(nx, ny, 1)
      nx /= l
      ny /= l
      const i = (y * S + x) * 4
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255)
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      img.data[i + 2] = Math.round((1 / l) * 0.5 * 255 + 127.5)
      img.data[i + 3] = 255
    }
  }
  octx.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(out)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  return tex
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c * (1 + k))))
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`
}

function wood(ctx: CanvasRenderingContext2D, S: number, base: string, r: () => number) {
  const plank = S / 14
  for (let row = 0; row < 14; row++) {
    const y = row * plank
    let x = -r() * S * 0.5
    while (x < S) {
      const len = S * (0.35 + r() * 0.35)
      ctx.fillStyle = shade(base, (r() - 0.5) * 0.22)
      ctx.fillRect(x, y, len, plank)
      // veta
      ctx.strokeStyle = shade(base, -0.16)
      ctx.globalAlpha = 0.16
      for (let g = 0; g < 5; g++) {
        const gy = y + r() * plank
        ctx.beginPath()
        ctx.moveTo(x, gy)
        ctx.bezierCurveTo(x + len * 0.3, gy + (r() - 0.5) * 4, x + len * 0.6, gy + (r() - 0.5) * 4, x + len, gy)
        ctx.stroke()
      }
      ctx.globalAlpha = 0.5
      ctx.strokeStyle = shade(base, -0.38)
      ctx.strokeRect(x + 0.5, y + 0.5, len, plank)
      ctx.globalAlpha = 1
      x += len
    }
  }
}

function speckle(ctx: CanvasRenderingContext2D, S: number, base: string, r: () => number, amt: number) {
  ctx.fillStyle = base
  ctx.fillRect(0, 0, S, S)
  for (let i = 0; i < 60; i++) {
    const x = r() * S,
      y = r() * S,
      rad = S * (0.05 + r() * 0.18)
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    const c = r() > 0.5 ? '255,255,255' : '0,0,0'
    g.addColorStop(0, `rgba(${c},${0.05 * amt})`)
    g.addColorStop(1, `rgba(${c},0)`)
    ctx.fillStyle = g
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2)
  }
  for (let i = 0; i < 2600 * amt; i++) {
    ctx.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '0,0,0'},${0.03 + r() * 0.05})`
    ctx.fillRect(r() * S, r() * S, 1.5, 1.5)
  }
}

function tiles(ctx: CanvasRenderingContext2D, S: number, n: number, line: string) {
  ctx.strokeStyle = line
  ctx.lineWidth = 3
  for (let i = 0; i <= n; i++) {
    const p = (i * S) / n
    ctx.beginPath()
    ctx.moveTo(p, 0)
    ctx.lineTo(p, S)
    ctx.moveTo(0, p)
    ctx.lineTo(S, p)
    ctx.stroke()
  }
}

export function floorTexture(id: string): Surf {
  const hit = cache.get(id)
  if (hit) return hit
  const S = 512
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const base = FLOORS.find((f) => f.id === id)?.base ?? '#c8a57c'
  const r = rng(id.length * 7919 + id.charCodeAt(0) * 31)
  let size = 2
  if (id === 'oak' || id === 'birch' || id === 'walnut') {
    wood(ctx, S, base, r)
    size = 2.1
  } else if (id === 'marble') {
    speckle(ctx, S, base, r, 0.5)
    ctx.strokeStyle = 'rgba(120,120,125,0.35)'
    for (let i = 0; i < 9; i++) {
      ctx.lineWidth = 0.6 + r() * 1.6
      ctx.beginPath()
      let x = r() * S,
        y = 0
      ctx.moveTo(x, y)
      while (y < S) {
        x += (r() - 0.5) * 90
        y += 30 + r() * 50
        ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    tiles(ctx, S, 2, 'rgba(150,150,150,0.5)')
    size = 1.6
  } else if (id === 'tile') {
    speckle(ctx, S, base, r, 0.4)
    tiles(ctx, S, 4, 'rgba(120,118,112,0.7)')
    size = 1.2
  } else {
    speckle(ctx, S, base, r, 1)
    tiles(ctx, S, 1, 'rgba(0,0,0,0.12)')
    size = 2.4
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  const wooden = id === 'oak' || id === 'birch' || id === 'walnut'
  const out = { tex, size, normal: normalFromCanvas(c, wooden ? 1.1 : 0.7) }
  cache.set(id, out)
  return out
}

/** superficies del exterior: losas de piedra, concreto, pasto y tierra */
export function surfaceTexture(kind: 'paver' | 'concrete' | 'grass' | 'soil' | 'gravel'): Surf {
  const key = `surf:${kind}`
  const hit = cache.get(key)
  if (hit) return hit
  const S = 512
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const r = rng(kind.length * 4099 + kind.charCodeAt(1) * 17)
  let size = 2
  if (kind === 'paver') {
    speckle(ctx, S, '#b9b4ab', r, 0.55)
    // losas grandes a junta corrida
    ctx.strokeStyle = 'rgba(70,66,60,0.55)'
    ctx.lineWidth = 2.5
    const rows = 4
    for (let i = 0; i < rows; i++) {
      const y = (i * S) / rows
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(S, y)
      ctx.stroke()
      const off = i % 2 ? S / 4 : 0
      for (let x = off; x <= S; x += S / 2) {
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x, y + S / rows)
        ctx.stroke()
      }
    }
    size = 2.4
  } else if (kind === 'concrete') {
    speckle(ctx, S, '#a39f97', r, 0.7)
    size = 3
  } else if (kind === 'gravel') {
    speckle(ctx, S, '#77756f', r, 0.35)
    for (let i = 0; i < 14000; i++) {
      ctx.fillStyle = `rgba(${r() > 0.5 ? '200,200,205' : '20,20,24'},${0.08 + r() * 0.12})`
      ctx.fillRect(r() * S, r() * S, 2, 2)
    }
    size = 2
  } else if (kind === 'soil') {
    speckle(ctx, S, '#3a2f26', r, 1.8)
    size = 1.5
  } else {
    ctx.fillStyle = '#5f8750'
    ctx.fillRect(0, 0, S, S)
    for (let i = 0; i < 16000; i++) {
      const g = r()
      ctx.strokeStyle = g > 0.5 ? `rgba(150,190,110,${0.12 + r() * 0.2})` : `rgba(30,60,30,${0.12 + r() * 0.2})`
      ctx.lineWidth = 1
      const x = r() * S,
        y = r() * S
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + (r() - 0.5) * 3, y - 3 - r() * 4)
      ctx.stroke()
    }
    size = 3
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  const out = { tex, size, normal: normalFromCanvas(c, kind === 'paver' ? 1.3 : kind === 'grass' ? 1.6 : kind === 'gravel' ? 2.2 : 1.1) }
  cache.set(key, out)
  return out
}

export type DetailKind = 'stucco' | 'concrete' | 'fabric' | 'wood'
const details = new Map<DetailKind, { map: THREE.Texture; normal: THREE.Texture; size: number }>()

/** Detalle fino para materiales lisos: una variación casi blanca que multiplica al color, y su relieve. */
export function detailTexture(kind: DetailKind): { map: THREE.Texture; normal: THREE.Texture; size: number } {
  const hit = details.get(kind)
  if (hit) return hit
  const S = kind === 'fabric' ? 128 : kind === 'concrete' ? 256 : 512
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const r = rng(kind.length * 7103 + kind.charCodeAt(0) * 13)
  let size = 1
  let strength = 1
  if (kind === 'stucco') {
    // pintura lisa: solo un grano parejo; las manchas grandes la hacían ver como cemento sucio
    ctx.fillStyle = '#f8f8f8'
    ctx.fillRect(0, 0, S, S)
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '190,190,190'},${0.03 + r() * 0.05})`
      const q = 1
      ctx.fillRect(r() * S, r() * S, q, q)
    }
    size = 0.6
    strength = 0.15
  } else if (kind === 'concrete') {
    speckle(ctx, S, '#f0f0f0', r, 1.3)
    for (let i = 0; i < 5000; i++) {
      ctx.fillStyle = `rgba(${r() > 0.6 ? '255,255,255' : '70,70,70'},${0.05 + r() * 0.1})`
      ctx.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2)
    }
    // poros
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(60,60,60,${0.2 + r() * 0.25})`
      ctx.beginPath()
      ctx.arc(r() * S, r() * S, 0.6 + r() * 1.3, 0, Math.PI * 2)
      ctx.fill()
    }
    size = 1.8
    strength = 0.9
  } else if (kind === 'fabric') {
    // tejido: hilos cruzados
    ctx.fillStyle = '#f2f2f2'
    ctx.fillRect(0, 0, S, S)
    const n = 32,
      q = S / n
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const over = (i + j) % 2 === 0
        const g = ctx.createLinearGradient(i * q, j * q, over ? i * q : (i + 1) * q, over ? (j + 1) * q : j * q)
        const v = 0.1 + r() * 0.08
        g.addColorStop(0, `rgba(0,0,0,${v})`)
        g.addColorStop(0.5, 'rgba(255,255,255,0.12)')
        g.addColorStop(1, `rgba(0,0,0,${v})`)
        ctx.fillStyle = g
        ctx.fillRect(i * q, j * q, q, q)
      }
    }
    size = 0.16
    strength = 1.6
  } else {
    // veta de madera a lo largo de u
    ctx.fillStyle = '#f3f3f3'
    ctx.fillRect(0, 0, S, S)
    for (let i = 0; i < 26; i++) {
      const y = r() * S,
        hgt = 6 + r() * 34
      ctx.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '90,70,50'},${0.03 + r() * 0.05})`
      ctx.fillRect(0, y, S, hgt)
      ctx.fillRect(0, y - S, S, hgt)
    }
    for (let i = 0; i < 230; i++) {
      const y = r() * S
      ctx.strokeStyle = `rgba(70,48,30,${0.03 + r() * 0.09})`
      ctx.lineWidth = 0.4 + r() * 0.9
      const a = (r() - 0.5) * 9,
        b = (r() - 0.5) * 9
      // la curva termina a la misma altura que empieza, para que la textura repita sin costura
      for (const o of [-S, 0, S]) {
        ctx.beginPath()
        ctx.moveTo(0, y + o)
        ctx.bezierCurveTo(S * 0.33, y + o + a, S * 0.66, y + o + b, S, y + o)
        ctx.stroke()
      }
    }
    size = 0.7
    strength = 0.9
  }
  const map = new THREE.CanvasTexture(c)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const out = { map, normal: normalFromCanvas(c, strength), size }
  details.set(kind, out)
  return out
}

let solar: THREE.CanvasTexture | null = null
/** celdas de un panel solar (un panel por textura) */
export function solarTexture(): THREE.CanvasTexture {
  if (solar) return solar
  const c = document.createElement('canvas')
  c.width = 192
  c.height = 320
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#c9ced6'
  ctx.fillRect(0, 0, 192, 320)
  const g = ctx.createLinearGradient(0, 0, 192, 320)
  g.addColorStop(0, '#14284a')
  g.addColorStop(1, '#0a1730')
  ctx.fillStyle = g
  for (let j = 0; j < 10; j++) for (let i = 0; i < 6; i++) ctx.fillRect(6 + i * 30.4, 6 + j * 30.9, 28.6, 29.1)
  solar = new THREE.CanvasTexture(c)
  solar.colorSpace = THREE.SRGBColorSpace
  solar.anisotropy = 8
  return solar
}

export type CladKind = 'stone' | 'board' | 'deck' | 'soffit' | 'mosaic' | 'asphalt' | 'lawn' | 'wall_tile'
const clads = new Map<CladKind, Surf>()

/** tono al azar alrededor de un color, sin salirse de su familia */
function vary(hex: string, r: () => number, amt: number, warm = 0): string {
  const n = parseInt(hex.slice(1), 16)
  const k = 1 + (r() - 0.5) * amt,
    w = (r() - 0.5) * warm
  const f = (c: number, o: number) => Math.max(0, Math.min(255, Math.round(c * k + o)))
  return `rgb(${f((n >> 16) & 255, w)},${f((n >> 8) & 255, 0)},${f(n & 255, -w)})`
}

/** veta de un tablón vertical u horizontal, sobre un color base */
function grainBoard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, base: string, r: () => number, up: boolean) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.fillStyle = vary(base, r, 0.26, 14)
  ctx.fillRect(x, y, w, h)
  const len = up ? h : w,
    wide = up ? w : h
  for (let i = 0; i < wide * 0.55; i++) {
    const o = r() * wide,
      a = (r() - 0.5) * wide * 0.18,
      b = (r() - 0.5) * wide * 0.18
    ctx.strokeStyle = r() > 0.3 ? `rgba(45,24,10,${0.05 + r() * 0.13})` : `rgba(255,220,170,${0.04 + r() * 0.08})`
    ctx.lineWidth = 0.6 + r() * 1.5
    ctx.beginPath()
    if (up) {
      ctx.moveTo(x + o, y)
      ctx.bezierCurveTo(x + o + a, y + len * 0.33, x + o + b, y + len * 0.66, x + o, y + len)
    } else {
      ctx.moveTo(x, y + o)
      ctx.bezierCurveTo(x + len * 0.33, y + o + a, x + len * 0.66, y + o + b, x + len, y + o)
    }
    ctx.stroke()
  }
  ctx.restore()
}

/** revestimientos de fachada y pisos exteriores, a escala real (`size` son los metros que cubre la imagen) */
export function cladTexture(kind: CladKind): Surf {
  const hit = clads.get(kind)
  if (hit) return hit
  const S = kind === 'mosaic' || kind === 'asphalt' ? 512 : 1024
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const r = rng(kind.length * 6151 + kind.charCodeAt(1) * 41)
  let size = 2,
    strength = 1.2
  if (kind === 'stone') {
    // laja en hiladas: alturas y largos irregulares, junta oscura y hundida
    size = 2.4
    strength = 2.4
    ctx.fillStyle = '#3d3830'
    ctx.fillRect(0, 0, S, S)
    const cols = ['#b3a58f', '#a59a88', '#8f8474', '#c0b29b', '#9b8c76', '#857c70', '#ab9f8f']
    const rows: number[] = []
    let sum = 0
    while (sum < S - 24) {
      const h = Math.min(S - sum, 26 + r() * 38)
      rows.push(h)
      sum += h
    }
    const k = S / sum
    let y = 0
    for (const h0 of rows) {
      const h = h0 * k
      const off = r() * 200
      let x = 0
      while (x < S - 1) {
        let w = 70 + r() * 210
        if (S - x - w < 60) w = S - x
        const base = cols[Math.floor(r() * cols.length)]
        const g = 1.6
        // la última y la primera se tocan a través de la costura: el corrimiento reparte las juntas
        for (const o of [0, -S]) {
          const X = x + off + o
          if (X > S || X + w < 0) continue
          ctx.save()
          ctx.beginPath()
          ctx.rect(X + g, y + g, w - g * 2, h - g * 2)
          ctx.clip()
          const seed = rng(Math.floor(x * 13 + y * 7) + 5)
          ctx.fillStyle = vary(base, seed, 0.3, 10)
          ctx.fillRect(X, y, w, h)
          for (let i = 0; i < 26; i++) {
            const yy = y + seed() * h
            ctx.fillStyle = seed() > 0.5 ? `rgba(255,245,225,${0.03 + seed() * 0.09})` : `rgba(30,24,16,${0.03 + seed() * 0.11})`
            ctx.fillRect(X + seed() * w * 0.7, yy, w * (0.1 + seed() * 0.5), 1 + seed() * 4)
          }
          // arista de arriba clara y de abajo en sombra: se lee el grueso de la laja
          ctx.fillStyle = 'rgba(255,248,232,0.2)'
          ctx.fillRect(X, y + g, w, 2)
          ctx.fillStyle = 'rgba(20,15,10,0.3)'
          ctx.fillRect(X, y + h - g - 3, w, 3)
          ctx.restore()
        }
        x += w
      }
      y += h
    }
  } else if (kind === 'wall_tile') {
    // porcelanato rectificado de 60 × 120 cm: veta apenas visible, tono que cambia un poco entre piezas y junta fina
    size = 2.4
    strength = 0.9
    const cols = 4,
      rows = 2,
      tw = S / cols,
      th = S / rows
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(i * tw, j * th, tw, th)
        ctx.clip()
        ctx.fillStyle = vary('#e9e7e2', r, 0.05, 4)
        ctx.fillRect(i * tw, j * th, tw, th)
        for (let k = 0; k < 26; k++) {
          const x = i * tw + r() * tw,
            y = j * th + r() * th,
            q = 40 + r() * 120
          const g = ctx.createRadialGradient(x, y, 0, x, y, q)
          const a = 0.02 + r() * 0.045
          g.addColorStop(0, r() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(150,142,130,${a})`)
          g.addColorStop(1, 'rgba(200,195,185,0)')
          ctx.fillStyle = g
          ctx.fillRect(i * tw, j * th, tw, th)
        }
        for (let k = 0; k < 4; k++) {
          let x = i * tw + r() * tw,
            y = j * th
          ctx.strokeStyle = `rgba(165,158,148,${0.02 + r() * 0.035})`
          ctx.lineWidth = 3 + r() * 7
          ctx.beginPath()
          ctx.moveTo(x, y)
          while (y < (j + 1) * th) {
            x += (r() - 0.42) * 46
            y += 14 + r() * 34
            ctx.lineTo(x, y)
          }
          ctx.stroke()
        }
        ctx.restore()
      }
    ctx.fillStyle = 'rgba(150,146,139,0.9)'
    for (let i = 0; i < cols; i++) ctx.fillRect(i * tw - 0.8, 0, 1.6, S)
    for (let j = 0; j < rows; j++) ctx.fillRect(0, j * th - 0.8, S, 1.6)
  } else if (kind === 'board' || kind === 'deck' || kind === 'soffit') {
    // tablones: parados en fachada, acostados en plafón y terraza
    const up = kind === 'board'
    const n = kind === 'board' ? 12 : kind === 'soffit' ? 14 : 12
    size = kind === 'deck' ? 1.7 : 1.56
    strength = 1.3
    ctx.fillStyle = '#1c130c'
    ctx.fillRect(0, 0, S, S)
    const base = kind === 'deck' ? '#8f6b4c' : '#a4703f'
    const q = S / n,
      gap = kind === 'deck' ? 5 : 4
    for (let i = 0; i < n; i++) {
      const cut = kind === 'deck' ? S * (0.2 + r() * 0.6) : -1
      const put = (a: number, b: number) =>
        up
          ? grainBoard(ctx, i * q + gap / 2, a, q - gap, b - a, base, r, true)
          : grainBoard(ctx, a, i * q + gap / 2, b - a, q - gap, base, r, false)
      if (cut > 0) {
        put(0, cut - 2)
        put(cut + 2, S)
      } else put(0, S)
    }
  } else if (kind === 'mosaic') {
    size = 1
    strength = 0.8
    ctx.fillStyle = '#dff1f2'
    ctx.fillRect(0, 0, S, S)
    const n = 20,
      q = S / n
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = vary(r() > 0.25 ? '#8fcbd3' : '#5fb0c0', r, 0.24)
        ctx.fillRect(i * q + 1.2, j * q + 1.2, q - 2.4, q - 2.4)
      }
  } else if (kind === 'asphalt') {
    size = 3
    speckle(ctx, S, '#4b4c4f', r, 0.6)
    for (let i = 0; i < 16000; i++) {
      ctx.fillStyle = `rgba(${r() > 0.5 ? '190,190,195' : '10,10,12'},${0.05 + r() * 0.12})`
      ctx.fillRect(r() * S, r() * S, 1.6, 1.6)
    }
  } else {
    // césped podado: hojas muy cortas y parejas, sin hojarasca
    size = 2.5
    strength = 1.1
    ctx.fillStyle = '#7d9a55'
    ctx.fillRect(0, 0, S, S)
    for (let i = 0; i < 52000; i++) {
      const g = r()
      ctx.strokeStyle = g > 0.55 ? `rgba(176,200,118,${0.1 + r() * 0.2})` : `rgba(52,78,32,${0.1 + r() * 0.22})`
      ctx.lineWidth = 0.8 + r() * 0.7
      const x = r() * S,
        y = r() * S,
        a = r() * 6.28,
        l = 4 + r() * 6
      for (const [ox, oy] of [
        [0, 0],
        [S, 0],
        [0, S],
        [-S, 0],
        [0, -S],
      ]) {
        if (x + ox < -12 || x + ox > S + 12 || y + oy < -12 || y + oy > S + 12) continue
        ctx.beginPath()
        ctx.moveTo(x + ox, y + oy)
        ctx.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l)
        ctx.stroke()
      }
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  const out = { tex, size, normal: normalFromCanvas(c, strength) }
  clads.set(kind, out)
  return out
}

const arts = new Map<string, THREE.CanvasTexture>()
/** cuadro abstracto con los colores del estilo: formas planas, sin imagen de nadie */
export function artTexture(cols: string[], seed: number): THREE.CanvasTexture {
  const key = cols.join() + seed
  const hit = arts.get(key)
  if (hit) return hit
  const W = 384,
    H = 512
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  const r = rng(seed * 7717 + 11)
  ctx.fillStyle = '#efe9de'
  ctx.fillRect(0, 0, W, H)
  const pick = () => cols[Math.floor(r() * cols.length)]
  const kind = seed % 3
  if (kind === 0) {
    // colinas superpuestas y un sol
    ctx.fillStyle = pick()
    ctx.beginPath()
    ctx.arc(W * (0.3 + r() * 0.4), H * 0.3, W * 0.17, 0, 7)
    ctx.fill()
    for (let i = 0; i < 4; i++) {
      const y = H * (0.48 + i * 0.13)
      ctx.fillStyle = shade(cols[i % cols.length], -0.05 * i)
      ctx.beginPath()
      ctx.moveTo(0, H)
      ctx.lineTo(0, y + (r() - 0.5) * 50)
      ctx.bezierCurveTo(W * 0.3, y - 60 - r() * 40, W * 0.6, y + 60, W, y - 20 + (r() - 0.5) * 60)
      ctx.lineTo(W, H)
      ctx.fill()
    }
  } else if (kind === 1) {
    // arcos concéntricos
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? '#efe9de' : cols[((i / 2) % cols.length) | 0]
      const q = W * (0.4 - i * 0.07)
      ctx.beginPath()
      ctx.arc(W / 2, H * 0.55, q, Math.PI, 0)
      ctx.lineTo(W / 2 + q, H * 0.86)
      ctx.lineTo(W / 2 - q, H * 0.86)
      ctx.fill()
    }
  } else {
    for (let i = 0; i < 6; i++) {
      ctx.globalAlpha = 0.85
      ctx.fillStyle = pick()
      ctx.beginPath()
      ctx.ellipse(W * (0.25 + r() * 0.5), H * (0.2 + r() * 0.6), W * (0.1 + r() * 0.2), H * (0.06 + r() * 0.13), r() * 3, 0, 7)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.strokeStyle = '#2c2a28'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(W * 0.3, H * 0.85)
    ctx.bezierCurveTo(W * 0.4, H * 0.5, W * 0.7, H * 0.55, W * 0.6, H * 0.15)
    ctx.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  arts.set(key, t)
  return t
}
