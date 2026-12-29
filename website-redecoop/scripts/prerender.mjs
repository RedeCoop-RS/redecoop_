/**
 * Após o vite build, gera HTML estático por rota com meta/OG/canonical únicos.
 * Crawlers e WhatsApp leem o primeiro HTML — sem isso, tudo parece a home.
 *
 * Saídas:
 *   dist/index.html (home já no build — reescrito)
 *   dist/{rota}/index.html
 *   dist/blog/{slug}/index.html
 *   dist/404.html
 *   dist/_shell.html e dist/_live.json (shell do Vite e endereços do build, usados pelo blog-live.mjs)
 *   dist/cooperativas/index.html + dist/completar-cadastro/index.html (SPA noindex)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SITE_NAME, DEFAULT_DESCRIPTION, staticRoutes, spaShellRoutes } from './seo-meta.mjs'
import { bodyForRoute } from './prerender-body.mjs'
import {
  SITE_URL,
  CONTACT_EMAIL,
  applySeo,
  withBody,
  fetchAllPosts,
  postPageHtml,
  blogIndexHtml,
  liveConfig,
  SHELL_FILE,
} from './seo-render.mjs'
import { LIVE_CONFIG_FILE } from './live-config.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DIST = join(__dirname, '..', 'dist')
const PUBLIC = join(__dirname, '..', 'public')

function writeRouteHtml(path, html) {
  if (path === '/') {
    writeFileSync(join(DIST, 'index.html'), html)
    return
  }
  const dir = join(DIST, path.replace(/^\//, ''))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'index.html'), html)
}

function ensureOgDefault() {
  const dest = join(PUBLIC, 'assets', 'imgs', 'og-default.jpg')
  const distDest = join(DIST, 'assets', 'imgs', 'og-default.jpg')
  const banner = join(PUBLIC, 'assets', 'imgs', 'bgs', 'banner-home.jpg')
  if (!existsSync(dest) && existsSync(banner)) {
    mkdirSync(dirname(dest), { recursive: true })
    copyFileSync(banner, dest)
    console.log('[prerender] og-default.jpg criado a partir do banner (substitua por card 1200×630 quando possível)')
  }
  if (existsSync(dest)) {
    mkdirSync(dirname(distDest), { recursive: true })
    copyFileSync(dest, distDest)
  }
}

async function main() {
  const shellPath = join(DIST, 'index.html')
  if (!existsSync(shellPath)) {
    console.error('[prerender] dist/index.html não encontrado. Rode vite build antes.')
    process.exit(1)
  }

  ensureOgDefault()
  const shell = readFileSync(shellPath, 'utf8')
  writeFileSync(join(DIST, SHELL_FILE), shell)
  writeFileSync(join(DIST, LIVE_CONFIG_FILE), `${JSON.stringify(liveConfig(), null, 2)}\n`)

  const websiteLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: SITE_URL,
    description: DEFAULT_DESCRIPTION,
    publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    inLanguage: 'pt-BR',
  }

  const contactLd = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: SITE_NAME,
    url: `${SITE_URL}/contato`,
    email: CONTACT_EMAIL,
    telephone: '+55-51-98131-0336',
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Rua Vítor Valpírio, 795 — Anchieta',
      addressLocality: 'Porto Alegre',
      addressRegion: 'RS',
      addressCountry: 'BR',
    },
    areaServed: { '@type': 'AdministrativeArea', name: 'Rio Grande do Sul' },
    sameAs: ['https://instagram.com/redecooprs', 'https://facebook.com/RedeCoop-RS'],
  }

  let posts = []
  try {
    posts = await fetchAllPosts()
  } catch (err) {
    console.warn(`[prerender] Aviso: posts Ghost não gerados (${err.message})`)
  }

  let count = 0
  for (const route of staticRoutes) {
    if (route.path === '/blog') {
      writeRouteHtml(route.path, blogIndexHtml(shell, posts))
      count++
      continue
    }
    const jsonLdExtra = []
    if (route.path === '/') jsonLdExtra.push(websiteLd)
    if (route.path === '/contato') jsonLdExtra.push(contactLd)

    const html = withBody(
      applySeo(shell, {
        title: route.title,
        description: route.description,
        path: route.path,
        image: route.image,
        jsonLdExtra,
      }),
      bodyForRoute(route.path, { posts, email: CONTACT_EMAIL }),
    )
    writeRouteHtml(route.path, html)
    count++
  }

  for (const route of spaShellRoutes) {
    const html = applySeo(shell, {
      title: route.title,
      path: route.path,
      noindex: true,
    })
    writeRouteHtml(route.path, html)
    count++
  }

  const notFound = withBody(
    applySeo(shell, {
      title: 'Página não encontrada',
      description: 'A página que você procura não existe ou foi movida.',
      path: '/404',
      noindex: true,
    }),
    bodyForRoute('/404'),
  )
  writeFileSync(join(DIST, '404.html'), notFound)
  count++

  try {
    for (const post of posts) {
      writeRouteHtml(`/blog/${post.slug}`, postPageHtml(shell, post))
      count++
    }
    console.log(`[prerender] ${posts.length} post(s) do blog`)
  } catch (err) {
    console.warn(`[prerender] Aviso ao gravar posts (${err.message})`)
  }

  console.log(`[prerender] ${count} HTML(s) gerados em ${DIST}`)
}

main().catch((err) => {
  console.error('[prerender]', err)
  process.exit(1)
})
