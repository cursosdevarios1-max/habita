export type Vec2 = { x: number; y: number }

export type Wall = { id: string; a: Vec2; b: Vec2; t: number; h: number }

export type OpeningKind = 'door' | 'window' | 'opening' | 'garage'

export type Opening = {
  id: string
  wall: string
  kind: OpeningKind
  /** metros desde `a` del muro al centro del vano */
  pos: number
  w: number
  h: number
  sill: number
  flip: boolean
}

export type Item = {
  id: string
  kind: string
  name: string
  x: number
  y: number
  /** grados; el frente del mueble apunta a +y local */
  rot: number
  w: number
  d: number
  h: number
  color?: string
}

export type Label = { id: string; x: number; y: number; name: string; type: string }

export type Plan = {
  walls: Wall[]
  openings: Opening[]
  items: Item[]
  labels: Label[]
  /** rumbo hacia el que mira la parte de arriba del plano, en grados (0 norte, 90 oriente) */
  north?: number
}

export type Room = {
  id: string
  poly: Vec2[]
  area: number
  cx: number
  cy: number
  name: string
  type: string
}

export type Severity = 'bad' | 'warn' | 'tip' | 'good'

export type Issue = { sev: Severity; code: string; msg: string; tip: string; items: string[]; room: string }

export type Report = {
  score: number
  grade: string
  empty: boolean
  free: number
  issues: Issue[]
  rooms: { id: string; name: string; score: number; free: number; items: number }[]
}

export type Note = { sev: string; title: string; text: string }

export type Underlay = {
  src: string
  /** posición en metros de la esquina superior izquierda */
  x: number
  y: number
  /** metros por pixel */
  scale: number
  w: number
  h: number
  opacity: number
  visible: boolean
}

export type ProjectKind = 'room' | 'house' | 'plan' | 'blank'

export type Project = {
  id: string
  name: string
  kind: ProjectKind
  createdAt: number
  updatedAt: number
  plan: Plan
  uses: string[]
  people: number
  style: string
  floor: string
  wallColor: string
  underlay?: Underlay
  photos: string[]
  notes: Note[]
  costPerM2: number
  /** niveles del volumen exterior; el plano y la calificación son siempre de una planta */
  levels?: 1 | 2
  /** lindero del terreno cuando es irregular, en las coordenadas del plano */
  lot?: Vec2[]
}

export type ViewMode = '3d' | 'plan' | 'split' | 'walk' | 'exterior'
export type Tool = 'select' | 'wall' | 'room' | 'door' | 'window' | 'measure' | 'erase' | 'calibrate'
export type Selection = { type: 'item' | 'wall' | 'opening' | 'room'; id: string } | null

export type TourData = { points: Vec2[]; stops: { room: string; name: string; x: number; y: number; idx: number }[] }
