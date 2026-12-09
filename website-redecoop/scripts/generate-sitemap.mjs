/**
 * Gera dist/sitemap.xml após o build / prerender.
 * Rotas estáticas (seo-meta) + posts do Ghost.
 * Em produção o blog-live.mjs serve o mesmo XML ao vivo; este arquivo fica como reserva.
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { fetchAllPosts, sitemapXml, SITEMAP_FIELDS } from './seo-render.mjs'

async function main() {
  let posts = []
  try {
    posts = await fetchAllPosts({ fields: SITEMAP_FIELDS })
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
}

main()
