import { Check, TriangleAlert } from 'lucide-react'
import { slugOf, type BlogDraft } from './draft'
import { plainText } from './editor/ghostHtml'
import { postSiteCrumb } from './siteLinks'

// Mesmo sufixo que o site põe no <title> (website-redecoop/src/components/Seo.tsx).
const SITE_SUFFIX = ' | RedeCoop RS'
const TITLE_MAX = 60
const DESCRIPTION_MAX = 160

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/** O que melhorar para o Google e para as redes. Nada aqui impede de publicar. */
export function seoTips(draft: BlogDraft): string[] {
  const tips: string[] = []
  const title = (draft.metaTitle || draft.title).trim()
  const description = (draft.metaDescription || draft.customExcerpt).trim()
  if (!title) tips.push('Falta o título.')
  else if (title.length > TITLE_MAX) tips.push('Título comprido: o Google costuma cortar o final. Dá para pôr uma versão curta em “Título no Google”.')
  if (!description) tips.push('Escreva o resumo (1 ou 2 frases): é o texto que aparece embaixo do título no Google.')
  else if (description.length > DESCRIPTION_MAX) tips.push(`Resumo com ${description.length} letras: o Google mostra só as primeiras ${DESCRIPTION_MAX}.`)
  if (!draft.featureImage) tips.push('Ponha uma imagem de capa: ela aparece no blog, no WhatsApp e nas redes.')
  else if (!draft.featureImageAlt.trim()) tips.push('Descreva a imagem de capa: ajuda o Google a entender a foto.')
  // Só as fotos do texto (kg-image): as de cartões do Ghost não se descrevem por aqui.
  const undescribed = (draft.html.match(/<img\b(?=[^>]*\bkg-image\b)(?![^>]*\balt="[^"]+")[^>]*>/g) || []).length
  if (undescribed) tips.push(undescribed === 1 ? 'Uma foto do texto está sem descrição.' : `${undescribed} fotos do texto estão sem descrição.`)
  return tips
}

/** Prévia do resultado no Google, com os mesmos textos que o site manda. */
export function BlogSerp({ draft }: { draft: BlogDraft }) {
  const title = (draft.metaTitle || draft.title).trim()
  const description = (draft.metaDescription || draft.customExcerpt).trim() || plainText(draft.html)
  return (
    <div className="blog-serp" role="group" aria-label="Prévia no Google">
      <p className="blog-serp__url">{postSiteCrumb(slugOf(draft))}</p>
      <p className="blog-serp__title">{cut(`${title || 'Título do post'}${SITE_SUFFIX}`, TITLE_MAX + 5)}</p>
      <p className="blog-serp__desc">{cut(description, DESCRIPTION_MAX) || 'O resumo do post aparece aqui.'}</p>
    </div>
  )
}

export function BlogSeoTips({ tips }: { tips: string[] }) {
  if (!tips.length) return <p className="blog-tips blog-tips--ok"><Check size={16} aria-hidden="true" /> Tudo certo para o Google.</p>
  return (
    <ul className="blog-tips">
      {tips.map((tip) => <li key={tip}><TriangleAlert size={15} aria-hidden="true" /> {tip}</li>)}
    </ul>
  )
}
