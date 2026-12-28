/**
 * Gera dist/sitemap.xml e dist/blog/feed.xml após o build / prerender.
 * Rotas estáticas (seo-meta) + posts do Ghost.
 * Em produção o blog-live.mjs serve os mesmos arquivos ao vivo; estes ficam como reserva.
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { FEED_PATH, LIST_FIELDS, feedXml, fetchAllPosts, sitemapXml } from './seo-render.mjs'

async function main() {
  let posts = []
  try {
    posts = await fetchAllPosts({ fields: LIST_FIELDS })
    console.log(`[sitemap] ${posts.length} post(s) do Ghost incluídos`)
  } catch (err) {
    console.warn(`[sitemap] Aviso: falha ao buscar posts do Ghost (${err.message}); gerando só rotas estáticas`)
  }

  const xml = sitemapXml(posts)
  const distDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
  mkdirSync(distDir, { recursive: true })
  const outPath = join(distDir, 'sitemap.xml')
  writeFileSync(outPath, xml)
  console.log(`[sitemap] Gerado: ${outPath} (${(xml.match(/<url>/g) || []).length} URLs)`)

  const feedFile = join(distDir, FEED_PATH.slice(1))
  mkdirSync(dirname(feedFile), { recursive: true })
  writeFileSync(feedFile, feedXml(posts))
  console.log(`[sitemap] Feed do blog: ${feedFile}`)
}

main()
