// Cổng vào máy thử: một địa chỉ duy nhất như Supabase thật, để admin-web chạy nguyên bản. Chỉ mở trên 127.0.0.1.
import http from 'node:http'
const DICH = { '/auth/v1': ['auth', 9999], '/rest/v1': ['rest', 3000], '/realtime/v1': ['realtime-dev.rt', 4000] }
function tim(url) {
  const dau = Object.keys(DICH).find((d) => url.startsWith(d)); if (!dau) return null
  const duong = url.slice(dau.length) || '/'
  return { host: DICH[dau][0], port: DICH[dau][1], path: dau === '/realtime/v1' ? `/socket${duong}` : duong }
}
const CORS = (req) => ({ 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-credentials': 'true',
  'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD', 'access-control-expose-headers': 'content-range,x-total-count' })
const may = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS(req)); return res.end() }
  const d = tim(req.url); if (!d) { res.writeHead(404, CORS(req)); return res.end() }
  const r = http.request({ ...d, method: req.method, headers: { ...req.headers, host: d.host } }, (tra) => {
    const h = Object.fromEntries(Object.entries(tra.headers).filter(([k]) => !k.startsWith('access-control-')))
    res.writeHead(tra.statusCode, { ...h, ...CORS(req) }); tra.pipe(res)
  })
  r.on('error', () => { if (!res.headersSent) res.writeHead(502, CORS(req)); res.end() }); req.pipe(r)
})
may.on('upgrade', (req, s) => {
  const d = tim(req.url); if (!d) return s.destroy()
  const r = http.request({ ...d, method: 'GET', headers: { ...req.headers, host: d.host } })
  r.on('upgrade', (tra, s2) => {
    s.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(tra.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`)
    s.pipe(s2).pipe(s); for (const x of [s, s2]) x.on('error', () => { s.destroy(); s2.destroy() })
  })
  r.on('response', () => s.destroy()); r.on('error', () => s.destroy()); r.end()
})
may.listen(8000)
