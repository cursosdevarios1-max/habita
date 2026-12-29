// Qué mueble escaneado (Poly Haven) sustituye a cada mueble del catálogo, cuando hay uno que encaje.
import type { ModelId } from './ph'

/** box: se ajusta a la huella · plant: escala pareja por altura · hang: cuelga del techo */
export type ModelSpec = { id: ModelId; fit: 'box' | 'plant' | 'hang'; turn?: number; /** piezas generadas que se conservan encima del modelo (por clave de material) */ keep?: readonly string[] }

const MODELS: Record<string, ModelSpec[]> = {
  armchair: [{ id: 'modern_arm_chair_01', fit: 'box' }],
  coffee_table: [{ id: 'modern_coffee_table_01', fit: 'box', turn: 1 }],
  // el buró conserva su lámpara de mesa
  nightstand: [{ id: 'side_table_01', fit: 'box', keep: ['metal', 'light'] }],
  dining_table4: [{ id: 'wooden_table_02', fit: 'box' }],
  dining_table6: [{ id: 'wooden_table_02', fit: 'box' }],
  chair: [{ id: 'dining_chair_02', fit: 'box' }],
  bookshelf: [{ id: 'wooden_display_shelves_01', fit: 'box', turn: 1 }],
  dresser: [{ id: 'vintage_wooden_drawer_01', fit: 'box' }],
  plant: [
    { id: 'potted_plant_01', fit: 'plant' },
    { id: 'potted_plant_02', fit: 'plant' },
  ],
  ceiling_light: [{ id: 'modern_ceiling_lamp_01', fit: 'hang' }],
}

/** el mismo mueble siempre recibe la misma variante */
export function modelFor(kind: string, itemId: string): ModelSpec | null {
  const l = MODELS[kind]
  if (!l) return null
  let h = 0
  for (let i = 0; i < itemId.length; i++) h = (h * 31 + itemId.charCodeAt(i)) >>> 0
  return l[h % l.length]
}
