import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { configured, inspectLive, approveLive } from './workspace.mjs'
import { tickets } from '../data/cases.mjs'
import { inputOf } from '../src/engine.mjs'

const root = resolve('dist'),
  port = Number(process.env.PORT || 4317)
const store = configured()
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.vtt': 'text/vtt',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
}
const pending = new Map()
function validate(value, message = 'Invalid request') {
  if (!value) throw Error(message)
}
async function handle(body) {
  const { action, scope, id, text, nonce } = body
  validate(/^rc-[0-9a-f-]{36}$/.test(scope))
  const item = tickets.find((t) => t.id === id)
  validate(item, 'Live mode accepts only the included synthetic tickets')
  if (action === 'inspect') {
    const result = await inspectLive(inputOf(item), store, { scope })
    if (result.route === 'review') {
      if (pending.size >= 200) pending.delete(pending.keys().next().value)
      result.nonce = crypto.randomUUID()
      pending.set(result.nonce, { result, scope })
    }
    return result
  }
  if (action === 'approve') {
    const p = pending.get(nonce)
    validate(
      p?.scope === scope && p.result.ticket.id === id && typeof text === 'string',
      'Open the ticket again to review it.',
    )
    pending.delete(nonce)
    return approveLive(p.result, text, store, scope)
  }
  throw Error('Unknown action')
}
http
  .createServer(async (req, res) => {
    const host = req.headers.host
    if (!['127.0.0.1:' + port, 'localhost:' + port].includes(host)) return res.writeHead(403).end()
    const url = new URL(req.url, 'http://' + host)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    )
    if (url.pathname === '/api/relaycase') {
      res.setHeader('Content-Type', 'application/json')
      if (
        req.method !== 'POST' ||
        req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/json'
      )
        return res.writeHead(403).end()
      try {
        let raw = ''
        for await (const part of req) {
          raw += part
          if (raw.length > 5000) throw Error('Request too large')
        }
        res.end(JSON.stringify(await handle(JSON.parse(raw))))
      } catch (error) {
        console.error('Request failed:', error.code || error.name)
        res
          .writeHead(400)
          .end(
            JSON.stringify({
              error:
                'Meko could not complete this request. Check the running service and handbook, then reopen the ticket.',
            }),
          )
      }
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
    try {
      const path = resolve(
        root,
        '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)),
      )
      validate(path.startsWith(root + sep) && mime[extname(path)])
      let data = await readFile(path)
      if (path.endsWith('/index.html'))
        data = data.toString().replace('data-mode="demo"', 'data-mode="meko"')
      if (extname(path) === '.mp4' && req.headers.range) {
        const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range)
        if (!m || +m[1] >= data.length || (m[2] && +m[2] < +m[1]))
          return res.writeHead(416, { 'Content-Range': 'bytes */' + data.length }).end()
        const start = +m[1],
          end = m[2] ? Math.min(+m[2], data.length - 1) : data.length - 1
        return res
          .writeHead(206, {
            'Content-Range': 'bytes ' + start + '-' + end + '/' + data.length,
            'Content-Length': end - start + 1,
            'Accept-Ranges': 'bytes',
            'Content-Type': 'video/mp4',
          })
          .end(data.subarray(start, end + 1))
      }
      res.writeHead(200, { 'Content-Type': mime[extname(path)] }).end(data)
    } catch {
      res.writeHead(404).end()
    }
  })
  .listen(port, '127.0.0.1', () => console.log('Relaycase · Meko at http://127.0.0.1:' + port))
