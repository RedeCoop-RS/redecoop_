/**
 * HTML com SEO para as rotas públicas, usado em dois momentos:
 *  - no build (prerender.mjs / generate-sitemap.mjs), para as rotas e posts que já existem;
 *  - em produção (blog-live.mjs), para posts publicados depois do build, sem novo deploy.
 * Só usa módulos do Node: roda na imagem final sem node_modules.
 */
import {
  SITE_NAME,
  DEFAULT_DESCRIPTION,
  DEFAULT_IMAGE,
  OG_IMAGE_WIDTH,
  OG_IMAGE_HEIGHT,
  staticRoutes,
  fullTitle,
} from './seo-meta.mjs'
import { bodyForPost, bodyForRoute } from './prerender-body.mjs'

export const SITE_URL = (process.env.VITE_SITE_URL ?? 'https://redecooprs.com.br').replace(/\/$/, '')
export const GHOST_URL = (process.env.VITE_GHOST_URL ?? 'https://redecooprs.com.br').replace(/\/$/, '')
export const GHOST_KEY = process.env.VITE_GHOST_API_KEY ?? '0cd73f92f827f0cfa64be9919d'
export const CONTACT_EMAIL = process.env.VITE_CONTACT_EMAIL ?? 'contato@redecooprs.com.br'
const GHOST_VERSION = 'v6.0'
const GHOST_TIMEOUT_MS = Number(process.env.GHOST_TIMEOUT_MS || 10000)
/** Hub WebSub do Google: quem publica avisa o hub, e o hub lê o feed na hora. */
export const WEBSUB_HUB = 'https://pubsubhubbub.appspot.com/'
export const FEED_PATH = '/blog/feed.xml'

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Texto para XML: além do escape, tira caracteres de controle (colar do Word) que invalidam o arquivo inteiro. */
function escapeXml(s) {
  return escapeHtml(String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''))
}

export function absoluteUrl(pathOrUrl) {
  if (!pathOrUrl) return `${SITE_URL}${DEFAULT_IMAGE}`
  if (pathOrUrl.startsWith('http')) return pathOrUrl
  return `${SITE_URL}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`
}

function setOrInsertMeta(html, attr, key, content) {
  const re = new RegExp(`<meta\\s+${attr}="${key}"\\s+content="[^"]*"\\s*/?>`, 'i')
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`
  if (re.test(html)) return html.replace(re, () => tag)
  return html.replace(/<\/head>/i, () => `    ${tag}\n  </head>`)
}

function removeMeta(html, attr, key) {
  const re = new RegExp(`\\s*<meta\\s+${attr}="${key}"\\s+content="[^"]*"\\s*/?>`, 'gi')
  return html.replace(re, '')
}

/** JSON dentro de <script>: `<` escapado para um título com "</script>" não fechar a tag. */
function jsonForScript(block) {
  return JSON.stringify(block).replace(/</g, '\\u003c')
}

export function applySeo(html, opts) {
  const {
    title = null,
    description = DEFAULT_DESCRIPTION,
    path = '/',
    canonical = null,
    image = DEFAULT_IMAGE,
    type = 'website',
    noindex = false,
    article = null,
    social = {},
    jsonLdExtra = [],
  } = opts

  const pageTitle = fullTitle(title)
  const url = canonical || `${SITE_URL}${path === '/' ? '/' : path}`
  const imageUrl = absoluteUrl(image)
  // max-image-preview:large deixa o Google (busca e Discover) usar a foto grande do post.
  const robots = noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large'
  const ogTitle = social.ogTitle || pageTitle
  const ogDescription = social.ogDescription || description
  const twitterImage = social.twitterImage ? absoluteUrl(social.twitterImage) : imageUrl

  let out = html
  // Funções como substituto: `$&`, `$1` etc. num título não podem virar padrão de replace.
  out = out.replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeHtml(pageTitle)}</title>`)
  out = setOrInsertMeta(out, 'name', 'description', description)
  out = setOrInsertMeta(out, 'name', 'robots', robots)
  out = out.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    () => `<link rel="canonical" href="${escapeHtml(url)}" />`,
  )

  out = setOrInsertMeta(out, 'property', 'og:site_name', SITE_NAME)
  out = setOrInsertMeta(out, 'property', 'og:locale', 'pt_BR')
  out = setOrInsertMeta(out, 'property', 'og:type', type)
  out = setOrInsertMeta(out, 'property', 'og:title', ogTitle)
  out = setOrInsertMeta(out, 'property', 'og:description', ogDescription)
  out = setOrInsertMeta(out, 'property', 'og:url', url)
  out = setOrInsertMeta(out, 'property', 'og:image', imageUrl)
  // Só a imagem padrão tem tamanho conhecido. Dizer 1200x630 para uma foto de outro tamanho corta a prévia.
  if (imageUrl === absoluteUrl(DEFAULT_IMAGE)) {
    out = setOrInsertMeta(out, 'property', 'og:image:width', OG_IMAGE_WIDTH)
    out = setOrInsertMeta(out, 'property', 'og:image:height', OG_IMAGE_HEIGHT)
  } else {
    out = removeMeta(out, 'property', 'og:image:width')
    out = removeMeta(out, 'property', 'og:image:height')
  }

  out = setOrInsertMeta(out, 'name', 'twitter:card', 'summary_large_image')
  out = setOrInsertMeta(out, 'name', 'twitter:title', social.twitterTitle || ogTitle)
  out = setOrInsertMeta(out, 'name', 'twitter:description', social.twitterDescription || ogDescription)
  out = setOrInsertMeta(out, 'name', 'twitter:image', twitterImage)
  out = setOrInsertMeta(out, 'name', 'twitter:site', '@redecooprs')

  // limpa article tags antigas do shell e reinsere se necessário
  out = removeMeta(out, 'property', 'article:published_time')
  out = removeMeta(out, 'property', 'article:modified_time')
  out = removeMeta(out, 'property', 'article:author')
  out = out.replace(/\s*<meta\s+property="article:tag"\s+content="[^"]*"\s*\/?>/gi, '')

  if (article) {
    if (article.publishedTime) {
      out = setOrInsertMeta(out, 'property', 'article:published_time', article.publishedTime)
    }
    if (article.modifiedTime) {
      out = setOrInsertMeta(out, 'property', 'article:modified_time', article.modifiedTime)
    }
    if (article.author) {
      out = setOrInsertMeta(out, 'property', 'article:author', article.author)
    }
    for (const tag of article.tags ?? []) {
      out = out.replace(
        /<\/head>/i,
        () => `    <meta property="article:tag" content="${escapeHtml(tag)}" />\n  </head>`,
      )
    }
  }

  // JSON-LD extras (além do Organization do index.html)
  out = out.replace(/\s*<script[^>]*data-seo-jsonld[^>]*>[\s\S]*?<\/script>/gi, '')
  for (const block of jsonLdExtra) {
    out = out.replace(
      /<\/head>/i,
      () => `    <script type="application/ld+json" data-seo-jsonld="true">${jsonForScript(block)}</script>\n  </head>`,
    )
  }

  return out
}

export function withBody(html, inner) {
  const text = String(inner || '').trim()
  if (!text) return html
  const block = `\n    <main id="prerendered">\n${text}\n    </main>`
  if (!html.includes('<div id="root"></div>')) {
    console.warn('[seo] <div id="root"> não encontrado; texto da rota não foi inserido')
    return html
  }
  return html.replace('<div id="root"></div>', () => `${block}\n    <div id="root"></div>`)
}

// ── Ghost (Content API, chave pública) ──

async function ghostGet(path, params) {
  const query = new URLSearchParams({ key: GHOST_KEY, ...params })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), GHOST_TIMEOUT_MS)
  try {
    const res = await fetch(`${GHOST_URL}/ghost/api/content/${path}?${query}`, {
      headers: { 'Accept-Version': GHOST_VERSION },
      signal: controller.signal,
    })
    return res
  } finally {
    clearTimeout(timer)
  }
}

/** Todos os posts publicados. `fields` reduz o payload (sitemap). */
export async function fetchAllPosts({ fields } = {}) {
  const posts = []
  let page = 1
  for (;;) {
    const params = { limit: '100', page: String(page) }
    if (fields) params.fields = fields
    else params.include = 'tags,authors'
    const res = await ghostGet('posts/', params)
    if (!res.ok) throw new Error(`Ghost API ${res.status}`)
    const data = await res.json()
    posts.push(...(data.posts ?? []))
    const pagination = data.meta?.pagination
    if (!pagination?.next) break
    page = pagination.next
  }
  return posts
}

/** Um post publicado pelo slug. `null` se não existe (ou não está publicado). */
export async function fetchPostBySlug(slug) {
  const res = await ghostGet(`posts/slug/${encodeURIComponent(slug)}/`, { include: 'tags,authors' })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Ghost API ${res.status}`)
  const data = await res.json()
  return data.posts?.[0] ?? null
}

// ── Regras de SEO dos posts ──

/** O site não tem área de membros: só posts públicos têm conteúdo para mostrar e indexar. */
export function isIndexablePost(post) {
  return !post.visibility || post.visibility === 'public'
}

/** URL canônica do post. Se o Ghost tiver uma canônica própria (texto publicado antes em outro site), ela vale. */
export function postCanonical(post) {
  const own = (post.canonical_url || '').trim()
  return /^https?:\/\//i.test(own) ? own : `${SITE_URL}/blog/${post.slug}`
}

export function postIsOwnCanonical(post) {
  return postCanonical(post) === `${SITE_URL}/blog/${post.slug}`
}

function plain(text) {
  return String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function postDescription(post) {
  const text = plain(post.meta_description || post.custom_excerpt || post.excerpt || post.plaintext || '')
  if (!text) return DEFAULT_DESCRIPTION
  return text.length > 160 ? `${text.slice(0, 157).trimEnd()}…` : text
}

/** HTML completo da página de um post, a partir do shell do Vite. */
export function postPageHtml(shell, post) {
  const path = `/blog/${post.slug}`
  const canonical = postCanonical(post)
  const description = postDescription(post)
  const image = post.og_image || post.feature_image || DEFAULT_IMAGE
  const author = post.authors?.[0]
  const tags = (post.tags ?? []).filter((t) => t.visibility !== 'internal').map((t) => t.name).filter(Boolean)
  const title = post.meta_title || post.title

  return withBody(
    applySeo(shell, {
      title,
      description,
      path,
      canonical,
      image,
      type: 'article',
      noindex: !isIndexablePost(post),
      social: {
        ogTitle: post.og_title || null,
        ogDescription: post.og_description || null,
        twitterTitle: post.twitter_title || null,
        twitterDescription: post.twitter_description || null,
        twitterImage: post.twitter_image || null,
      },
      article: {
        publishedTime: post.published_at,
        modifiedTime: post.updated_at,
        author: author?.name,
        tags,
      },
      jsonLdExtra: [
        {
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: post.title,
          description,
          image: [absoluteUrl(image)],
          datePublished: post.published_at,
          dateModified: post.updated_at,
          mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
          inLanguage: 'pt-BR',
          keywords: tags.length ? tags.join(', ') : undefined,
          author: author
            ? { '@type': 'Person', name: author.name }
            : { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
          publisher: {
            '@type': 'Organization',
            name: SITE_NAME,
            url: SITE_URL,
            logo: { '@type': 'ImageObject', url: `${SITE_URL}/assets/imgs/logo.png` },
          },
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Blog', item: `${SITE_URL}/blog` },
            { '@type': 'ListItem', position: 2, name: post.title, item: canonical },
          ],
        },
      ],
    }),
    bodyForPost(post),
  )
}

/** HTML de /blog com a lista de posts no corpo (links internos para o Google descobrir os novos). */
export function blogIndexHtml(shell, posts) {
  const route = staticRoutes.find((r) => r.path === '/blog')
  const visible = posts.filter(isIndexablePost)
  return withBody(
    applySeo(shell, {
      title: route.title,
      description: route.description,
      path: route.path,
      image: route.image,
      jsonLdExtra: [
        {
          '@context': 'https://schema.org',
          '@type': 'Blog',
          name: `Blog ${SITE_NAME}`,
          url: `${SITE_URL}/blog`,
          description: route.description,
          inLanguage: 'pt-BR',
          publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
          blogPost: visible.slice(0, 20).map((post) => ({
            '@type': 'BlogPosting',
            headline: post.title,
            url: postCanonical(post),
            datePublished: post.published_at,
            dateModified: post.updated_at,
          })),
        },
      ],
    }),
    bodyForRoute('/blog', { posts: visible, email: CONTACT_EMAIL }),
  )
}

function urlEntry({ loc, lastmod, changefreq, priority }) {
  return [
    '  <url>',
    `    <loc>${escapeXml(loc)}</loc>`,
    lastmod ? `    <lastmod>${new Date(lastmod).toISOString()}</lastmod>` : null,
    changefreq ? `    <changefreq>${changefreq}</changefreq>` : null,
    priority ? `    <priority>${priority}</priority>` : null,
    '  </url>',
  ]
    .filter(Boolean)
    .join('\n')
}

function changedAt(post) {
  return post.updated_at || post.published_at
}

function newestChange(posts) {
  return posts.reduce((max, p) => {
    const at = changedAt(p)
    return at && (!max || new Date(at) > new Date(max)) ? at : max
  }, null)
}

/**
 * sitemap.xml: rotas estáticas + posts públicos com canônica própria.
 * `lastmod` vem do Ghost (updated_at): é o sinal que o Google usa para voltar a uma URL.
 */
export function sitemapXml(posts) {
  const listed = posts.filter((p) => isIndexablePost(p) && postIsOwnCanonical(p))
  const newest = newestChange(listed)
  const entries = [
    ...staticRoutes.map((r) =>
      urlEntry({
        loc: `${SITE_URL}${r.path === '/' ? '/' : r.path}`,
        lastmod: r.path === '/blog' ? newest : null,
        changefreq: r.changefreq,
        priority: r.priority,
      }),
    ),
    ...listed.map((p) =>
      urlEntry({
        loc: `${SITE_URL}/blog/${p.slug}`,
        lastmod: p.updated_at ?? p.published_at,
        changefreq: 'monthly',
        priority: '0.8',
      }),
    ),
  ]
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n')
}

export const SITEMAP_FIELDS = 'slug,updated_at,published_at,visibility,canonical_url'

const FEED_LIMIT = 50

/**
 * Feed Atom do blog (/blog/feed.xml), com o hub WebSub declarado.
 * O Google aceita Atom como sitemap (campos link e updated) e recomenda WebSub para avisar
 * mudanças na hora: o painel avisa o hub ao publicar e o hub busca este arquivo.
 * Ordem: alterados mais recentemente primeiro, para um post antigo editado também aparecer.
 */
export function feedXml(posts) {
  const route = staticRoutes.find((r) => r.path === '/blog')
  const listed = posts
    .filter((p) => isIndexablePost(p) && postIsOwnCanonical(p))
    .sort((a, b) => new Date(changedAt(b)) - new Date(changedAt(a)))
    .slice(0, FEED_LIMIT)
  const self = `${SITE_URL}${FEED_PATH}`
  const iso = (value) => new Date(value).toISOString()
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="pt-BR">',
    `  <title>Blog ${escapeXml(SITE_NAME)}</title>`,
    `  <subtitle>${escapeXml(route.description)}</subtitle>`,
    `  <id>${escapeXml(SITE_URL)}/blog</id>`,
    `  <link rel="self" type="application/atom+xml" href="${escapeXml(self)}" />`,
    `  <link rel="alternate" type="text/html" href="${escapeXml(SITE_URL)}/blog" />`,
    `  <link rel="hub" href="${escapeXml(WEBSUB_HUB)}" />`,
    `  <updated>${iso(newestChange(listed) || 0)}</updated>`,
    `  <author><name>${escapeXml(SITE_NAME)}</name></author>`,
    ...listed.map((post) => {
      const url = escapeXml(`${SITE_URL}/blog/${post.slug}`)
      const summary = plain(post.custom_excerpt || post.excerpt || '')
      return [
        '  <entry>',
        `    <title>${escapeXml(post.title || post.slug)}</title>`,
        `    <id>${url}</id>`,
        `    <link rel="alternate" type="text/html" href="${url}" />`,
        `    <published>${iso(post.published_at || changedAt(post))}</published>`,
        `    <updated>${iso(changedAt(post))}</updated>`,
        summary ? `    <summary>${escapeXml(summary)}</summary>` : null,
        '  </entry>',
      ]
        .filter(Boolean)
        .join('\n')
    }),
    '</feed>',
    '',
  ].join('\n')
}

/** Campos leves para a lista do blog e o feed. */
export const LIST_FIELDS = 'slug,title,custom_excerpt,excerpt,updated_at,published_at,visibility,canonical_url'

/** Shell do Vite sem SEO de rota, gravado pelo prerender. O blog-live.mjs parte dele. */
export const SHELL_FILE = '_shell.html'

/**
 * Endereços usados no build, gravados em dist/_live.json. Sem isto, uma imagem gerada com outro
 * --build-arg (homologação, teste local) subia o blog ao vivo lendo o Ghost de produção.
 */
export function liveConfig() {
  return {
    VITE_SITE_URL: SITE_URL,
    VITE_GHOST_URL: GHOST_URL,
    VITE_GHOST_API_KEY: GHOST_KEY,
    VITE_CONTACT_EMAIL: CONTACT_EMAIL,
  }
}
