export type Loaded = { src: string; w: number; h: number; data: ImageData }

/** Carga una imagen (archivo o data URL), la reduce a `maxDim` y devuelve sus pixeles. */
export function loadImage(input: File | string, maxDim = 1400): Promise<Loaded> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = typeof input === 'string' ? input : URL.createObjectURL(input)
    img.onload = () => {
      const k = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight))
      const w = Math.max(1, Math.round(img.naturalWidth * k))
      const h = Math.max(1, Math.round(img.naturalHeight * k))
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      const data = ctx.getImageData(0, 0, w, h)
      const src = c.toDataURL('image/jpeg', 0.82)
      if (typeof input !== 'string') URL.revokeObjectURL(url)
      resolve({ src, w, h, data })
    }
    img.onerror = () => reject(new Error('No se pudo leer la imagen'))
    img.src = url
  })
}
