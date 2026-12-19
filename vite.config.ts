import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Dev-only comment store: the app's comment tool reads and writes utilities/ui-comments.json
// through /__comments. Not part of the production build (apply: 'serve').
const COMMENTS = fileURLToPath(new URL('./utilities/ui-comments.json', import.meta.url))

function uiComments(): Plugin {
  const read = () => (fs.existsSync(COMMENTS) ? JSON.parse(fs.readFileSync(COMMENTS, 'utf8')) : [])
  const write = (list: unknown[]) => fs.writeFileSync(COMMENTS, JSON.stringify(list, null, 2) + '\n')
  return {
    name: 'ui-comments',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__comments', (req, res) => {
        let body = ''
        req.on('data', (c) => (body += c))
        req.on('end', () => {
          const list = read()
          const now = new Date().toISOString()
          if (req.method === 'POST') {
            const n = list.reduce((m: number, c: { n: number }) => Math.max(m, c.n), 0) + 1
            list.push({ n, ...JSON.parse(body), status: 'open', created: now })
            write(list)
          } else if (req.method === 'PATCH') {
            const { n, status } = JSON.parse(body)
            const c = list.find((c: { n: number }) => c.n === n)
            if (c) Object.assign(c, { status, updated: now })
            write(list)
          }
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(list))
        })
      })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), uiComments()],
  server: { watch: { ignored: ['**/utilities/**', '**/data/original/**', '**/data/temp/**', '**/.venv/**'] } },
})
