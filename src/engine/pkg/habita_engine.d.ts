/* tslint:disable */
/* eslint-disable */

export class Baker {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * `tris`: 9 por triángulo, en el mundo · `albedo`: 3 por triángulo · `flags`: 1 = se ve por las dos caras
     */
    constructor(tris: Float32Array | number[], albedo: Float32Array | number[], flags: Uint8Array | number[], sky: Float32Array | number[], inside: Uint8Array | number[], cfg: string);
    /**
     * sondas para los muebles: 9 armónicos esféricos por color y la fracción inválida (28 por punto)
     */
    probes(pts: Float32Array | number[], spp: number, seed: number): Float32Array;
    /**
     * a qué recorte de la textura pertenece cada triángulo y cómo se llega a él desde el mundo
     */
    set_charts(chart: Uint32Array | number[], map: Float32Array | number[], w: number): void;
    /**
     * luz de la vuelta anterior: sondas (12 por punto) y, si ya la hay, la textura limpia
     */
    set_light(sh: Float32Array | number[], n: Uint32Array | number[], min: Float32Array | number[], max: Float32Array | number[], px: Float32Array | number[]): void;
    /**
     * `pts`: punto y normal (6 por muestra). Devuelve rojo, verde, azul, varianza y fracción inválida
     */
    texels(pts: Float32Array | number[], spp: number, seed: number): Float32Array;
}

/**
 * Geometría fusionada por material, lista para subir a la GPU. Cada grupo se lee por índice.
 */
export class Meshes {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    extras(): string;
    indices(i: number): Uint32Array;
    key(i: number): number;
    len(): number;
    normals(i: number): Float32Array;
    /**
     * tríos (dueño, primer triángulo, cuántos)
     */
    owners(i: number): Uint32Array;
    positions(i: number): Float32Array;
    uvs(i: number): Float32Array;
}

export function arrange_json(req: string): string;

/**
 * Limpia el grano sin borrar sombras. `px`: rojo, verde, azul y varianza por texel; `id`: a qué cara
 * pertenece cada texel (0 = vacío). Los vacíos junto a una cara se rellenan para que el filtrado no los mezcle.
 */
export function clean_light(px: Float32Array | number[], id: Uint32Array | number[], w: number, passes: number): Float32Array;

export function detect_walls_json(rgba: Uint8Array | number[], w: number, h: number, thr: number, scale: number, real_width: number, height: number): string;

export function evaluate_json(req: string): string;

/**
 * Todos los muebles fusionados por material.
 */
export function furniture_mesh(req: string): Meshes;

/**
 * Convierte las ventanas de fachada en ventanales de piso a techo. Devuelve {plan, changed}.
 */
export function glaze_json(plan: string): string;

export function house_json(req: string): string;

/**
 * El mayor rectángulo construible dentro de un terreno convexo.
 */
export function inscribed_json(req: string): string;

/**
 * Mapa de normales (RGBA) a partir de la luminancia de una imagen RGBA.
 */
export function normal_map(rgba: Uint8Array | number[], w: number, h: number, strength: number): Uint8Array;

/**
 * Cuadrilátero a partir de sus cuatro lados y un ángulo o una diagonal.
 */
export function quad_json(req: string): string;

/**
 * Cuartos cerrados de un plano. Entrada y salida en JSON.
 */
export function rooms_json(plan: string): string;

/**
 * Muros, vanos, marcos, zoclos y fachada de un plano, fusionados por material.
 */
export function shell_mesh(req: string): Meshes;

export function tour_json(plan: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_baker_free: (a: number, b: number) => void;
    readonly __wbg_meshes_free: (a: number, b: number) => void;
    readonly arrange_json: (a: number, b: number) => [number, number];
    readonly baker_new: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number) => [number, number, number];
    readonly baker_probes: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly baker_set_charts: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly baker_set_light: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number) => void;
    readonly baker_texels: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly clean_light: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly detect_walls_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly evaluate_json: (a: number, b: number) => [number, number];
    readonly furniture_mesh: (a: number, b: number) => number;
    readonly glaze_json: (a: number, b: number) => [number, number];
    readonly house_json: (a: number, b: number) => [number, number];
    readonly inscribed_json: (a: number, b: number) => [number, number];
    readonly meshes_extras: (a: number) => [number, number];
    readonly meshes_indices: (a: number, b: number) => [number, number];
    readonly meshes_key: (a: number, b: number) => number;
    readonly meshes_len: (a: number) => number;
    readonly meshes_normals: (a: number, b: number) => [number, number];
    readonly meshes_owners: (a: number, b: number) => [number, number];
    readonly meshes_positions: (a: number, b: number) => [number, number];
    readonly meshes_uvs: (a: number, b: number) => [number, number];
    readonly normal_map: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly quad_json: (a: number, b: number) => [number, number];
    readonly rooms_json: (a: number, b: number) => [number, number];
    readonly shell_mesh: (a: number, b: number) => number;
    readonly tour_json: (a: number, b: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
