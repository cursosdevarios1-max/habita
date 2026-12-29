import react from '@vitejs/plugin-react'
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/** en desarrollo, la app manda aquí sus registros de rendimiento y fallas: logs/habita.log */
function diagLog(): Plugin {
  return {
    name: 'habita-log',
    apply: 'serve',
    configureServer(server) {
      const dir = join(server.config.root, 'logs')
      const file = join(dir, 'habita.log')
      server.middlewares.use('/__habita/log', (req, res) => {
        // solo la propia página: otra web abierta en el navegador no puede escribir aquí
        const from = req.headers.origin
        if (req.method !== 'POST' || (from && new URL(from).host !== req.headers.host)) {
          res.statusCode = 403
          return res.end()
        }
        let body = ''
        req.on('data', (d) => {
          if (body.length < 200_000) body += d
        })
        req.on('end', () => {
          mkdirSync(dir, { recursive: true })
          if (existsSync(file) && statSync(file).size > 2_000_000) renameSync(file, join(dir, 'habita.anterior.log'))
          const at = new Date().toISOString()
          appendFileSync(
            file,
            body
              .split('\n')
              .filter(Boolean)
              .map((l) => `${at} ${l}\n`)
              .join(''),
          )
          res.statusCode = 204
          res.end()
        })
      })
    },
  }
}

export default defineConfig({
  // rutas relativas: la misma compilación sirve en la raíz o en una subcarpeta (GitHub Pages)
  base: './',
  plugins: [react(), diagLog()],
  server: { port: 5183, strictPort: false, watch: { ignored: ['**/logs/**'] } },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
})
