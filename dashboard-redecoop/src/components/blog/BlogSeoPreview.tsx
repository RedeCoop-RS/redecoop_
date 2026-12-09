import type { BlogDraft } from '@/services/blog.service'
import { postSiteCrumb } from './siteLinks'

// Mesmo sufixo que o site põe no <title> (website-redecoop/src/components/Seo.tsx).
const SITE_SUFFIX = ' | RedeCoop RS'
const TITLE_MAX = 60
const DESCRIPTION_MAX = 160

function plainText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/**
 * Prévia do resultado no Google com os mesmos fallbacks do site:
 * título = "Título para o Google" ou título do post; descrição = "Descrição para o Google",
 * resumo ou começo do texto.
 */
export function BlogSeoPreview({ draft }: { draft: BlogDraft }) {
  const title = (draft.metaTitle || draft.title).trim()
  const fullTitle = `${title || 'Título do post'}${SITE_SUFFIX}`
  const ownDescription = (draft.metaDescription || draft.customExcerpt).trim()
  const description = ownDescription || plainText(draft.html)
  const tips: string[] = []
  if (!title) tips.push('Falta o título.')
  else if (fullTitle.length > TITLE_MAX) tips.push(`Título com ${fullTitle.length} caracteres (com “${SITE_SUFFIX.trim()}”): o Google costuma cortar depois de ${TITLE_MAX}. Use “Título para o Google” para uma versão curta.`)
  if (!ownDescription) tips.push('Sem resumo: o Google monta a descrição com o começo do texto. Escreva um resumo de 1 ou 2 frases.')
  else if (ownDescription.length > DESCRIPTION_MAX) tips.push(`Descrição com ${ownDescription.length} caracteres: acima de ${DESCRIPTION_MAX} o Google corta.`)
  if (!draft.featureImage && !draft.ogImage) tips.push('Sem imagem de destaque: no WhatsApp e nas redes aparece a imagem padrão do site.')
  if (draft.visibility !== 'public') tips.push('Só posts “Público” aparecem completos no site e entram no Google. O site da RedeCoop não tem área de membros.')
  if (draft.resource === 'page') tips.push('Páginas do Ghost não aparecem no site da RedeCoop. Para ir ao Google, crie um post.')

  return (
    <section className="blog-serp" aria-label="Prévia no Google">
      <p className="blog-serp__label">Prévia no Google</p>
      <div className="blog-serp__card">
        <p className="blog-serp__url">{postSiteCrumb(draft.slug)}</p>
        <p className="blog-serp__title">{cut(fullTitle, TITLE_MAX + 5)}</p>
        <p className="blog-serp__desc">{cut(description, DESCRIPTION_MAX) || 'Escreva o texto ou um resumo para aparecer aqui.'}</p>
      </div>
      {tips.length > 0 ? (
        <ul className="blog-serp__tips">
          {tips.map((tip) => <li key={tip}>{tip}</li>)}
        </ul>
      ) : (
        <p className="blog-serp__ok">Pronto para o Google.</p>
      )}
    </section>
  )
}
