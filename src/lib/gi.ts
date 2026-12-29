import * as THREE from 'three'

/**
 * Cómo leen los materiales la luz horneada del interior (la calcula `bake.ts` con el trazador en Rust).
 *
 * · Muros, pisos y techos la toman de una textura (`aLm` dice en qué parte del atlas está cada vértice).
 * · Muebles, marcos y lo demás la toman de una rejilla de sondas: cuánta luz llega y de qué lado.
 * · Los reflejos salen de una captura del cuarto donde está la cámara, corregida con las medidas del cuarto,
 *   para que el ventanal se refleje en el piso en su sitio y no flotando a lo lejos.
 *
 * Va en el prototipo del material: así también la reciben los muebles escaneados, sin tocarlos uno por uno.
 */
export const baked = { on: false }

const dummy = new THREE.DataTexture(new Uint8Array(4), 1, 1)
const dummy3 = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1)
const dummyCube = new THREE.CubeTexture()

export const LU = {
  hAtlas: { value: dummy as THREE.Texture },
  hSH: { value: dummy3 as THREE.Data3DTexture },
  hSHn: { value: new THREE.Vector3(1, 1, 1) },
  hSH0: { value: new THREE.Vector3() },
  hSH1: { value: new THREE.Vector3(1, 1, 1) },
  /** la casa por dentro: lo que queda afuera se alumbra con el cielo */
  hBox0: { value: new THREE.Vector3() },
  hBox1: { value: new THREE.Vector3() },
  hRoom: { value: dummyCube as THREE.Texture },
  hRoom0: { value: new THREE.Vector3() },
  hRoom1: { value: new THREE.Vector3() },
  hRoomAt: { value: new THREE.Vector3() },
  /** luz media donde se tomó la captura; 0 = todavía no hay captura */
  hRoomE: { value: 0 },
  /** cuánto se baja lo de afuera, como cuando un fotógrafo mezcla dos exposiciones */
  hOut: { value: 1 },
  /** cuánto brillan pantallas y focos a la exposición actual */
  hGlow: { value: 1 },
}

const VERT = 'attribute vec2 aLm;\nvarying vec2 hLm;\nvarying vec3 hWp;\n'
const VERT_END = `#include <fog_vertex>
  hLm = aLm;
  vec4 hW = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    hW = instanceMatrix * hW;
  #endif
  hWp = ( modelMatrix * hW ).xyz;`

const FRAG = `varying vec2 hLm;
varying vec3 hWp;
uniform sampler2D hAtlas;
uniform highp sampler3D hSH;
uniform vec3 hSHn, hSH0, hSH1, hBox0, hBox1, hRoom0, hRoom1, hRoomAt;
uniform samplerCube hRoom;
uniform float hRoomE, hOut, hGlow;
float hLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
// dos armónicos por canal con reconstrucción no lineal: conserva de qué lado viene la luz sin valores negativos
float hL1( float r0, vec3 r1, vec3 n ) {
  float l = length( r1 );
  r0 = max( r0, 1e-5 );
  float k = min( l / r0, 0.97 );
  float q = max( 0.5 + 0.5 * dot( r1 / max( l, 1e-6 ), n ), 1e-4 );
  float a = ( 1.0 - k ) / ( 1.0 + k );
  return r0 * ( a + ( 1.0 - a ) * ( 2.0 + 2.0 * k ) * pow( q, 1.0 + 2.0 * k ) );
}
struct HProbe { vec4 a, b, c; };
HProbe hProbe( vec3 p ) {
  vec3 g = clamp( ( p - hSH0 ) / ( hSH1 - hSH0 ), 0.0, 1.0 ) * ( hSHn - 1.0 ) + 0.5;
  vec3 s = vec3( 1.0 / ( hSHn.x * 3.0 ), 1.0 / hSHn.yz );
  HProbe o;
  o.a = textureLod( hSH, g * s, 0.0 );
  o.b = textureLod( hSH, ( g + vec3( hSHn.x, 0.0, 0.0 ) ) * s, 0.0 );
  o.c = textureLod( hSH, ( g + vec3( hSHn.x * 2.0, 0.0, 0.0 ) ) * s, 0.0 );
  return o;
}
vec3 hIrr( HProbe h, vec3 n ) {
  vec3 c0 = h.a.rgb * 0.886227;
  vec3 cy = vec3( h.a.a, h.b.rg ) * 0.511664, cz = vec3( h.b.ba, h.c.r ) * 0.511664, cx = h.c.gba * 0.511664;
  return vec3( hL1( c0.r, vec3( cx.r, cy.r, cz.r ), n ), hL1( c0.g, vec3( cx.g, cy.g, cz.g ), n ), hL1( c0.b, vec3( cx.b, cy.b, cz.b ), n ) );
}
`

const MAPS = `
bool hIn = hLm.x > 0.5 || ( all( greaterThan( hWp, hBox0 ) ) && all( lessThan( hWp, hBox1 ) ) );
#if defined( RE_IndirectDiffuse ) && defined( USE_ENVMAP )
  if ( hIn ) {
    vec3 hN = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
    vec3 hG = transformNormalByInverseViewMatrix( nonPerturbedNormal, viewMatrix );
    HProbe hP = hProbe( hWp + hG * 0.2 );
    vec3 hE = hIrr( hP, hN );
    if ( hLm.x > 0.5 ) {
      // el relieve fino de la superficie se conserva comparando la luz sobre la normal con y sin relieve
      float hK = clamp( hLum( hE ) / max( hLum( hIrr( hP, hG ) ), 1e-4 ), 0.6, 1.5 );
      vec4 hM = textureLod( hAtlas, hLm - 1.0, 0.0 );
      if ( hM.a > 0.99 ) hE = hM.rgb * hK;
      else if ( hM.a > 0.01 ) hE = mix( hE, hM.rgb / hM.a * hK, hM.a );
    }
    irradiance = vec3( 0.0 );
    iblIrradiance = hE;
    vec3 hR = reflect( - geometryViewDir, geometryNormal );
    hR = normalize( mix( hR, geometryNormal, pow4( material.roughness ) ) );
    hR = transformDirectionByInverseViewMatrix( hR, viewMatrix );
    if ( hRoomE > 0.0 ) {
      vec3 hQ = clamp( hWp, hRoom0, hRoom1 );
      // fuera del cuarto capturado la dirección se usa tal cual
      float hFar = distance( hQ, hWp );
      vec3 hT = max( ( hRoom1 - hQ ) / hR, ( hRoom0 - hQ ) / hR );
      vec3 hD = hQ + hR * max( min( min( hT.x, hT.y ), hT.z ), 0.0 ) - hRoomAt;
      hD = mix( hD, hR, step( 0.3, hFar ) );
      float hS = clamp( hLum( hE ) / hRoomE, 0.12, 1.5 );
      radiance += textureLod( hRoom, hD, roughnessToMip( material.roughness ) ).rgb * mix( 1.0, hS, smoothstep( 0.05, 0.35, material.roughness ) );
    } else {
      radiance += hE * 0.25;
    }
  } else {
    iblIrradiance += getIBLIrradiance( geometryNormal );
    radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
  }
  #ifdef USE_CLEARCOAT
    clearcoatRadiance += radiance;
  #endif
#endif
`

type Shader = { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }
/** agrega la lectura de luz horneada; los materiales que ya parchan su shader la llaman al final */
export function bakedShader(sh: Shader) {
  // siempre, aunque esta variante no los use: three guarda una sola lista de valores por material, la de la última
  // variante compilada. Al volver a Interior desde Exterior el programa salía del caché sin sus texturas y no dibujaba
  Object.assign(sh.uniforms, LU)
  if (!baked.on) return
  sh.vertexShader = VERT + sh.vertexShader.replace('#include <fog_vertex>', VERT_END)
  sh.fragmentShader =
    FRAG +
    sh.fragmentShader
      .replace('#include <lights_fragment_maps>', MAPS)
      // pantallas y focos se calibraron para una exposición fija; aquí la cámara abre mucho más
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= hGlow;')
      // después de la bruma, para que también ella se atenúe
      .replace('#include <fog_fragment>', '#include <fog_fragment>\n  if ( ! hIn ) gl_FragColor.rgb *= hOut;')
}
/** parte de la clave del programa: el mismo material se compila distinto con y sin luz horneada */
export const bakedKey = () => (baked.on ? '|horno' : '')

const proto = THREE.MeshStandardMaterial.prototype as unknown as {
  onBeforeCompile: (sh: Shader) => void
  customProgramCacheKey: () => string
}
proto.onBeforeCompile = bakedShader
proto.customProgramCacheKey = () => 'habita' + bakedKey()

// Una lámpara que no alcanza un punto no necesita calcular su brillo ahí: con quince focos era lo más caro del cuadro.
const RE_POINT = /(getPointLightInfo\([\s\S]*?)(\n\s*)(RE_Direct\( directLight)/
const CHUNK = THREE.ShaderChunk as Record<string, string>
if (!CHUNK.lights_fragment_begin.includes('if ( directLight.visible ) RE_Direct'))
  CHUNK.lights_fragment_begin = CHUNK.lights_fragment_begin.replace(RE_POINT, '$1$2if ( directLight.visible ) $3')

/**
 * Material del vecindario (calle, césped, casas y árboles de fondo): solo sol y cielo. Las lámparas de la casa no
 * llegan hasta allá, y ocupa casi toda la pantalla.
 */
export function farMat<T extends THREE.MeshStandardMaterial>(m: T, extra?: { key: string; patch: (sh: Shader) => void }): T {
  const before = m.onBeforeCompile as unknown as (sh: Shader) => void
  const key = m.customProgramCacheKey.bind(m)
  m.onBeforeCompile = ((sh: Shader) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <lights_fragment_begin>',
      CHUNK.lights_fragment_begin.replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'),
    )
    extra?.patch(sh)
    before.call(m, sh)
  }) as unknown as typeof m.onBeforeCompile
  m.customProgramCacheKey = () => key() + '|lejos' + (extra?.key ?? '')
  return m
}
