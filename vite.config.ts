import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// Runs the same /api files locally that Vercel runs online.
const localApi = (mode: string): Plugin => ({
  name: 'local-api',
  configureServer(server) {
    server.middlewares.use('/api', async (req, res) => {
      const name = (req.url ?? '').split(/[?/]/).filter(Boolean)[0]
      if (name !== 'agent' && name !== 'rule') { res.statusCode = 404; return res.end() }
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk as Buffer)
      delete process.env.GEMINI_API_KEY // otherwise an old value wins over the file
      process.env.GEMINI_API_KEY = loadEnv(mode, process.cwd(), '').GEMINI_API_KEY
      const mod = await server.ssrLoadModule(`/api/${name}.ts`)
      const request = new Request(`http://localhost/api/${name}`, { method: req.method, headers: { 'content-type': 'application/json' }, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined })
      const out: Response = await mod.default.fetch(request)
      res.statusCode = out.status
      res.setHeader('content-type', 'application/json')
      res.end(await out.text())
    })
  },
})

export default defineConfig(({ mode }) => ({ plugins: [react(), localApi(mode)] }))
