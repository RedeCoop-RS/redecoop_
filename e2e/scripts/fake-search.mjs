/**
 * Google e Bing de mentira, para testar o aviso automático do blog sem mandar nada para a internet.
 *
 *   node e2e/scripts/fake-search.mjs            (porta 4999)
 *   BLOG_SEARCH_TEST_ORIGIN=http://127.0.0.1:4999   (variável da API)
 *
 * Confere o que os de verdade conferem: o hub busca o feed e exige que ele declare o hub; o
 * IndexNow exige o arquivo da chave no site; os dois abrem a página avisada. GET /log mostra o que
 * chegou. A inspeção de URL responde "não reconhecido" até FAKE_INDEX_SECONDS após o aviso.
 */
import http from 'node:http'

const PORT = Number(process.env.FAKE_SEARCH_PORT || 4999)
const INDEX_AFTER_MS = Number(process.env.FAKE_INDEX_SECONDS || 20) * 1000
const HUB = 'https://pubsubhubbub.appspot.com/'
const log = []
const seen = new Map()

async function open(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    return { status: response.status, body: await response.text() }
  } catch (error) {
    return { status: 0, body: String(error) }
  }
}

function record(kind, detail) {
  const entry = { at: new Date().toISOString(), kind, ...detail }
  log.push(entry)
  console.log(JSON.stringify(entry))
}

async function hub(body) {
  const topic = body.get('hub.url')
  const feed = await open(topic)
  const urls = [...feed.body.matchAll(/<entry>[\s\S]*?<id>([^<]+)<\/id>/g)].map((match) => match[1])
  const ok =
    body.get('hub.mode') === 'publish' && feed.status === 200 && feed.body.includes(`rel="hub" href="${HUB}"`) && feed.body.includes(`href="${topic}"`)
  const newest = urls[0] ? (await open(urls[0])).status : null
  for (const url of urls) if (!seen.has(url)) seen.set(url, Date.now())
  record('hub', { ok, topic, feed: feed.status, newest: urls[0] ?? null, newestStatus: newest })
  return ok ? 204 : 400
}

async function indexNow(text) {
  const { host, key, keyLocation, urlList } = JSON.parse(text)
  const file = await open(keyLocation)
  const pages = await Promise.all(urlList.map(async (url) => [url, (await open(url)).status]))
  const sameHost = urlList.every((url) => new URL(url).host === host)
  const status = file.status !== 200 || file.body.trim() !== key ? 403 : sameHost ? 200 : 422
  record('indexnow', { ok: status === 200, key: file.status, pages })
  return status
}

function inspect(text) {
  const { inspectionUrl } = JSON.parse(text)
  const since = seen.get(inspectionUrl)
  const indexed = Boolean(since) && Date.now() - since > INDEX_AFTER_MS
  record('inspect', { url: inspectionUrl, indexed })
  return {
    inspectionResult: {
      indexStatusResult: indexed
        ? { verdict: 'PASS', coverageState: 'Enviada e indexada', lastCrawlTime: new Date(since + INDEX_AFTER_MS).toISOString() }
        : { verdict: 'NEUTRAL', coverageState: 'O URL não é reconhecido pelo Google' },
    },
  }
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://fake')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const text = Buffer.concat(chunks).toString()
    const json = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
    try {
      if (url.pathname === '/log') return json(200, log)
      if (url.pathname === '/hub') return res.writeHead(await hub(new URLSearchParams(text))).end()
      if (url.pathname === '/indexnow') return res.writeHead(await indexNow(text)).end()
      if (url.pathname === '/token') {
        const assertion = new URLSearchParams(text).get('assertion') || ''
        const claims = JSON.parse(Buffer.from(assertion.split('.')[1] || '', 'base64url').toString() || '{}')
        record('token', { ok: claims.aud === 'https://oauth2.googleapis.com/token', account: claims.iss })
        return json(200, { access_token: 'token-de-mentira', expires_in: 3600 })
      }
      if (req.headers.authorization !== 'Bearer token-de-mentira') return json(401, { error: { message: 'sem token' } })
      if (url.pathname === '/webmasters/v3/sites') {
        return json(200, { siteEntry: [{ siteUrl: process.env.FAKE_PROPERTY || 'http://127.0.0.1:8088/', permissionLevel: 'siteFullUser' }] })
      }
      const sitemap = /^\/webmasters\/v3\/sites\/([^/]+)\/sitemaps\/([^/]+)$/.exec(url.pathname)
      if (sitemap && req.method === 'PUT') {
        const file = decodeURIComponent(sitemap[2])
        const { status } = await open(file)
        record('sitemap', { ok: status === 200, property: decodeURIComponent(sitemap[1]), file, status })
        return res.writeHead(status === 200 ? 204 : 400).end()
      }
      if (url.pathname === '/v1/urlInspection/index:inspect') return json(200, inspect(text))
      return json(404, { error: { message: `rota desconhecida: ${url.pathname}` } })
    } catch (error) {
      record('erro', { path: url.pathname, message: String(error) })
      return json(500, { error: { message: String(error) } })
    }
  })
  .listen(PORT, '127.0.0.1', () => console.log(`[fake-search] http://127.0.0.1:${PORT} (GET /log mostra os avisos)`))
