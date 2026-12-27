import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { build, type Plugin } from 'vite'

// Compile a small independent viewer even during development. It must start
// without Vite's websocket, the main application, API calls or CDN assets.
async function viewer(root: string, dev: boolean) {
  const bundle = await build({
    root, configFile: false, publicDir: false, logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"',
      ...(dev ? { 'import.meta.env.VITE_TOURISM_API_URL': JSON.stringify('/tourism-api') } : {}) },
    oxc: { jsx: { development: false } },
    build: {
      write: false, assetsDir: 'pocket-assets',
      rolldownOptions: { input: resolve(root, 'pocket.html') },
    },
  })
  const files = new Map<string, string | Uint8Array>()
  for (const entry of Array.isArray(bundle) ? bundle : [bundle]) {
    if (!('output' in entry)) throw new Error('Cannot build offline viewer in watch mode')
    for (const file of entry.output) {
      files.set('/' + file.fileName, file.type === 'asset' ? file.source : file.code)
    }
  }
  const extra = ['/manifest.webmanifest', '/guide-180.png', '/guide-192.png', '/guide-512.png']
  const worker = readFileSync(resolve(root, 'pocket-worker.js'), 'utf8')
  const hash = createHash('sha256').update(worker)
  for (const [key, content] of files) hash.update(key).update(content)
  for (const name of extra) hash.update(readFileSync(resolve(root, 'public' + name)))
  const version = hash.digest('hex').slice(0, 16)
  const paths = JSON.stringify([...files.keys(), ...extra])
  files.set('/sw.js', `const CACHE = 'bashgid-viewer-${version}', FILES = ${paths}\n` + worker)
  return files
}

export function pocketPlugin(): Plugin {
  let root: string
  let dev = false
  let pending: ReturnType<typeof viewer> | undefined
  function assets() {
    pending ??= viewer(root, dev).catch(error => { pending = undefined; throw error })
    return pending
  }
  return {
    name: 'bashgid-pocket',
    configResolved(config) { root = config.root; dev = config.command === 'serve' },
    configureServer(server) {
      server.watcher.on('change', file => {
        if (/\.(tsx?|css|js|html|webmanifest|png)$/.test(file)) pending = undefined
      })
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (!['/sw.js', '/pocket.html'].includes(path) && !path.startsWith('/pocket-assets/')) return next()
        try {
          const content = (await assets()).get(path)
          if (!content) { res.statusCode = 404; res.end(); return }
          const type = path.endsWith('.html') ? 'text/html' : path.endsWith('.css') ? 'text/css'
            : path.endsWith('.png') ? 'image/png' : 'text/javascript'
          res.setHeader('Content-Type', type + '; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache')
          res.end(content)
        } catch (error) { next(error) }
      })
    },
    async generateBundle() {
      for (const [path, source] of await assets()) {
        this.emitFile({ type: 'asset', fileName: path.slice(1), source })
      }
    },
  }
}
