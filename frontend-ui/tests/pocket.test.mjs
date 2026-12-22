import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const root = new URL('../', import.meta.url)
const read = name => readFileSync(new URL(name, root), 'utf8')
const manifest = JSON.parse(read('public/manifest.webmanifest'))

test('standalone application uses local PNG icons at the advertised sizes', () => {
  assert.equal(manifest.start_url, '/')
  assert.equal(manifest.display, 'standalone')
  for (const icon of manifest.icons) {
    const data = readFileSync(new URL('public' + icon.src, root))
    assert.equal(data.readUInt32BE(0), 0x89504e47)
    assert.equal(data.readUInt32BE(16) + 'x' + data.readUInt32BE(20), icon.sizes)
  }
  assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'))
})

function worker(online) {
  const handlers = {}
  const origin = 'https://example.org'
  const files = ['/pocket.html', '/pocket-assets/app.js']
  const downloaded = []
  const removed = []
  const store = {
    addAll: requests => downloaded.push(...requests.map(r => r.url)),
    match: path => downloaded.includes(path) ? 'cached ' + path : undefined,
  }
  runInNewContext(read('pocket-worker.js'), {
    CACHE: 'bashgid-viewer-current', FILES: files,
    Request: class { constructor(url) { this.url = url } },
    self: { location: { origin }, addEventListener: (event, fn) => { handlers[event] = fn },
      skipWaiting() {}, clients: { claim() {} } },
    caches: { open: async () => store, keys: async () => ['bashgid-viewer-old', 'unrelated', 'bashgid-viewer-current'],
      delete: async key => removed.push(key) },
    URL,
    fetch: async () => { if (!online) throw new Error('offline'); return 'live' },
  })
  function run(event, args = {}) {
    let result
    handlers[event]({ ...args, waitUntil: p => { result = p }, respondWith: p => { result = p } })
    return result
  }
  const request = (path, mode = 'navigate', method = 'GET') =>
    run('fetch', { request: { url: new URL(path, origin).href, method, mode } })
  return { run, request, downloaded, removed }
}

test('offline viewer replaces failed navigation only and isolates user data and map tiles', async () => {
  const { run, request, removed, downloaded } = worker(false)
  await run('install')
  await run('activate')
  assert.deepEqual(removed, ['bashgid-viewer-old'])
  assert.deepEqual(downloaded, ['/pocket.html', '/pocket-assets/app.js'])
  for (const path of ['/', '/places/lake', '/routes/new?suggested=1', '/routes/15', '/discover', '/journeys', '/journeys/12']) {
    assert.equal(await request(path), 'cached /pocket.html')
  }
  for (const path of ['/admin', '/account', '/users/me', '/auth/login', '/tourism-api/my-routes', '/tourism-api/journeys/12',
    '/ai-api/chat', 'https://tile.openstreetmap.org/5/3/5.png', 'https://example.net/pocket.html']) {
    assert.equal(request(path), undefined)
  }
  assert.equal(request('/routes/15', 'cors'), undefined)
  assert.equal(request('/pocket.html', 'navigate', 'POST'), undefined)
  assert.equal(await request('/pocket-assets/app.js', 'cors'), 'cached /pocket-assets/app.js')
})

test('normal navigation goes to the live app when connected', async () => {
  const { request } = worker(true)
  assert.equal(await request('/places/shulgan-tash'), 'live')
})
