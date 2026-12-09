/**
 * Servidor do blog ao vivo, ao lado do nginx no container do site.
 *
 * Por que existe: o site é estático e o prerender só conhece os posts que existiam no build.
 * Um post publicado depois disso não tinha arquivo, e o nginx respondia 404 para o Google
 * até o próximo deploy. Aqui o nginx pergunta primeiro a este servidor por:
 *   /blog/:slug   → HTML do post com título, descrição, canônica, Open Graph e JSON-LD
 *   /blog         → lista com links para todos os posts
 *   /sitemap.xml  → sitemap com os posts publicados até agora (lastmod = updated_at do Ghost)
 * Resposta 404 = post não existe (o nginx mostra o 404.html). Se o Ghost cair e não houver
 * cópia em cache, responde 502 e o nginx volta para os arquivos gerados no build.
 *
 * Só usa módulos do Node. Variáveis: WEBSITE_DIST, BLOG_LIVE_PORT, BLOG_LIVE_HOST,
 * BLOG_LIVE_TTL_SECONDS e as mesmas VITE_GHOST_URL / VITE_GHOST_API_KEY / VITE_SITE_URL do build.
 */
import http from 'node:http'
import { readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  SHELL_FILE,
  SITEMAP_FIELDS,
  blogIndexHtml,
  fetchAllPosts,
  fetchPostBySlug,
  postPageHtml,
  sitemapXml,
} from './seo-render.mjs'

const DIST = process.env.WEBSITE_DIST || join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const PORT = Number(process.env.BLOG_LIVE_PORT || 4010)
const HOST = process.env.BLOG_LIVE_HOST || '127.0.0.1'
const TTL_MS = Math.max(5, Number(process.env.BLOG_LIVE_TTL_SECONDS || 60)) * 1000
const MISS_TTL_MS = 15_000
const MAX_ENTRIES = 500
// Slugs do Ghost: minúsculas, números e hífen.
const SLUG = /^[a-z0-9][a-z0-9-]{0,190}$/
const LIST_FIELDS = 'slug,title,custom_excerpt,excerpt,updated_at,published_at,visibility,canonical_url'

let shellCache = { mtimeMs: 0, html: '' }

/** Relido quando o arquivo muda (novo deploy com volume, por exemplo). */
function shell() {
  const file = join(DIST, SHELL_FILE)
  const { mtimeMs } = statSync(file)
  if (mtimeMs !== shellCache.mtimeMs) shellCache = { mtimeMs, html: readFileSync(file, 'utf8') }
  return shellCache.html
}

const cache = new Map()
const inflight = new Map()

/**
 * Cache curto por chave. Pedidos simultâneos à mesma chave esperam a mesma busca.
 * Se o Ghost falhar, devolve a última versão boa (mesmo vencida) em vez de erro.
 */
async function cached(key, produce) {
  const hit = cache.get(key)
  if (hit && Date.now() < hit.expires) return hit
  if (inflight.has(key)) return inflight.get(key)
  const job = produce()
    .then((result) => {
      const entry = { ...result, expires: Date.now() + (result.status === 404 ? MISS_TTL_MS : TTL_MS) }
      cache.delete(key)
      cache.set(key, entry)
      if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value)
      return entry
    })
    .catch((error) => {
      if (hit && hit.status === 200) {
        console.warn(`[blog-live] ${key}: Ghost indisponível (${error.message}); servindo cópia anterior`)
        return hit
      }
      throw error
    })
    .finally(() => inflight.delete(key))
  inflight.set(key, job)
  return job
}

const HTML = 'text/html; charset=utf-8'

async function route(pathname) {
  if (pathname === '/sitemap.xml') {
    return cached('sitemap', async () => ({
      status: 200,
      type: 'application/xml; charset=utf-8',
      body: sitemapXml(await fetchAllPosts({ fields: SITEMAP_FIELDS })),
    }))
  }
  if (pathname === '/blog' || pathname === '/blog/') {
    return cached('blog', async () => ({
      status: 200,
      type: HTML,
      body: blogIndexHtml(shell(), await fetchAllPosts({ fields: LIST_FIELDS })),
    }))
  }
  const match = /^\/blog\/([^/]+)\/?$/.exec(pathname)
  if (match) {
    let slug = ''
    try {
      slug = decodeURIComponent(match[1])
    } catch {
      return { status: 404 }
    }
    if (!SLUG.test(slug)) return { status: 404 }
    return cached(`post:${slug}`, async () => {
      const post = await fetchPostBySlug(slug)
      if (!post) return { status: 404 }
      return { status: 200, type: HTML, body: postPageHtml(shell(), post) }
    })
  }
  return { status: 404 }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost')
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok\n')
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' }).end()
    return
  }
  try {
    const result = await route(url.pathname)
    if (result.status !== 200) {
      res.writeHead(result.status).end()
      return
    }
    res.writeHead(200, {
      'content-type': result.type,
      'cache-control': 'public, max-age=60',
      'x-blog-live': '1',
    })
    res.end(req.method === 'HEAD' ? undefined : result.body)
  } catch (error) {
    console.warn(`[blog-live] ${url.pathname}: ${error.message}`)
    // 502: o nginx cai para os arquivos estáticos do build.
    res.writeHead(502).end()
  }
})

server.listen(PORT, HOST, () => {
  console.log(`[blog-live] ouvindo em http://${HOST}:${PORT} (dist: ${DIST}, cache: ${TTL_MS / 1000}s)`)
})
