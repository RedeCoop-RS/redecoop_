import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Monitor, Smartphone, X } from 'lucide-react'
import type { BlogAuthor, BlogTag } from '@/services/blog.service'
import type { BlogDraft } from './draft'
import { escapeHtml, youtubeThumb } from './editor/ghostHtml'

/** Resumo de website-redecoop/src/styles/{blog,ghost-content}.css: mantenha parecido com lá. */
const SITE_CSS = `
*{box-sizing:border-box}body{margin:0;background:#fff;font-family:Inter,system-ui,sans-serif;color:#15171a}
article{max-width:720px;margin:0 auto;padding:1.5rem 20px 3rem}
.media{margin:0 0 1.25rem;border-radius:8px;overflow:hidden}.media img{width:100%;display:block}
.media figcaption{padding:8px 2px 0;font-size:.8rem;color:#8a948e}
h1.title{margin:0;font-size:1.5rem;font-weight:800;letter-spacing:-.025em;line-height:1.28;color:#122017;overflow-wrap:anywhere}
.lead{margin:.7rem 0 0;font-size:.98rem;line-height:1.55;color:#5b675f}
.meta{margin:10px 0 1.35rem;font-size:.8rem;font-weight:600;color:#8a948e}
.body{font-size:1.125rem;line-height:1.7;word-break:break-word}.body>*{margin:0}.body>*+*{margin-top:1.4em}
.body h2,.body h3,.body h4{color:#0a0a0a;line-height:1.25;letter-spacing:-.02em}
.body h2{font-size:1.45em;font-weight:800}.body h3{font-size:1.2em}.body h4{font-size:1.05em}
.body a{color:#009640;font-weight:600;text-underline-offset:2px}.body ul,.body ol{padding-left:1.5em}.body li+li{margin-top:.35em}
.body blockquote{padding-left:1.15em;border-left:3px solid #009640;color:#3d4a42}.body hr{border:0;border-top:1px solid #e5e7eb}
.body pre{overflow:auto;background:#111827;color:#f9fafb;padding:1em;border-radius:8px;font-size:.9em}
.body table{width:100%;border-collapse:collapse}.body th,.body td{border:1px solid #e5e7eb;padding:.5em .7em;text-align:left}
.body img{display:block;max-width:100%;width:100%;height:auto}.body figure{margin-left:0;margin-right:0}
.body figcaption{margin-top:.65em;font-size:.88rem;line-height:1.4;color:#6b7280;text-align:center}
.kg-gallery-row{display:flex;gap:.75em}.kg-gallery-row+.kg-gallery-row{margin-top:.75em}.kg-gallery-image{flex:1 1 0}.kg-gallery-image img{height:100%;object-fit:cover}
.kg-callout-card{display:flex;gap:.75rem;padding:1rem 1.15rem;border-radius:10px;background:#f3f4f6}
.kg-callout-card-green,.kg-cta-bg-green{background:#e8f5ee}.kg-callout-card-yellow,.kg-cta-bg-yellow{background:#fff8d6}
.kg-callout-card-blue,.kg-cta-bg-blue{background:#e8f1fd}.kg-callout-card-red,.kg-cta-bg-red{background:#fdeaea}.kg-cta-bg-grey{background:#f3f4f6}
.kg-button-card{text-align:center}.kg-button-card.kg-align-left{text-align:left}
.kg-button-card a,.kg-product-card-button,.kg-header-card-button,.kg-cta-button{display:inline-block;min-width:140px;padding:.7em 1.2em;border-radius:999px;background:#009640;color:#fff!important;font-weight:700;text-decoration:none;text-align:center}
.kg-bookmark-container{display:flex;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;color:inherit!important;text-decoration:none}
.kg-bookmark-content{padding:1rem;flex:1}.kg-bookmark-thumbnail{flex:0 0 38%}.kg-bookmark-icon{width:20px!important;display:inline-block!important}
.kg-toggle-card,.kg-file-card-container,.kg-product-card-container,.kg-audio-card{display:block;border:1px solid #e5e7eb;border-radius:10px;padding:.9rem 1rem;color:inherit!important;text-decoration:none}
.kg-cta-card{border-radius:10px;padding:1.15rem}.kg-header-card{padding:2.5rem 1.5rem;text-align:center;border-radius:12px;color:#fff}
.kg-toggle-card svg,.kg-file-card svg{width:18px}.kg-product-card-rating svg{width:20px}.kg-toggle-card button{border:0;background:none;float:right}
.kg-video-overlay,.kg-video-player-container,.kg-audio-player,.kg-audio-hide,.kg-audio-thumbnail.placeholder{display:none}.body video{width:100%}
.video{position:relative;aspect-ratio:16/9;background:#111 center/cover;border-radius:8px;display:grid;place-items:center;color:#fff;font-weight:700}
.video span{background:rgba(0,0,0,.65);border-radius:999px;padding:.5em 1.1em;font-size:.95rem}`

/** A prévia roda sem scripts, então vídeo não toca: mostra a capa dele. */
function stillVideos(html: string): string {
  const body = new DOMParser().parseFromString(html, 'text/html').body
  for (const frame of body.querySelectorAll('iframe')) {
    const thumb = youtubeThumb(frame.getAttribute('src') || '')
    const still = body.ownerDocument.createElement('div')
    still.className = 'video'
    if (thumb) still.style.backgroundImage = `url("${thumb}")`
    still.innerHTML = '<span>▶ Vídeo</span>'
    frame.replaceWith(still)
  }
  return body.innerHTML
}

function buildPage(draft: BlogDraft, author: string, tags: string[], minutes: number): string {
  const date = new Date(draft.publishedAt || Date.now()).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })
  const meta = [author, date, minutes ? `${minutes} min` : '', ...tags].filter(Boolean).map(escapeHtml).join(' · ')
  const caption = draft.featureImageCaption ? `<figcaption>${escapeHtml(draft.featureImageCaption)}</figcaption>` : ''
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${SITE_CSS}</style></head><body><article>
${draft.featureImage ? `<figure class="media"><img src="${escapeHtml(draft.featureImage)}" alt="">${caption}</figure>` : ''}
<h1 class="title">${escapeHtml(draft.title || 'Sem título')}</h1>
${draft.customExcerpt ? `<p class="lead">${escapeHtml(draft.customExcerpt)}</p>` : ''}
<p class="meta">${meta}</p><div class="body">${stillVideos(draft.html)}</div></article></body></html>`
}

interface BlogPreviewProps {
  draft: BlogDraft
  tags: BlogTag[]
  authors: BlogAuthor[]
  minutes: number
  onClose: () => void
}

export function BlogPreview({ draft, tags, authors, minutes, onClose }: BlogPreviewProps) {
  const [phone, setPhone] = useState(false)
  const author = authors.find((item) => item.id === draft.authorIds[0])?.name || ''
  const tagNames = draft.tagIds.map((id) => tags.find((tag) => tag.id === id)?.name || '')
  return createPortal(
    <section className="blog-preview" role="dialog" aria-modal="true" aria-label="Pré-visualização">
      <header className="blog-writer__bar">
        <strong>Assim fica no site</strong>
        <div className="blog-switch" role="group" aria-label="Tamanho da tela">
          <button type="button" aria-pressed={!phone} onClick={() => setPhone(false)}><Monitor size={16} aria-hidden="true" /> Computador</button>
          <button type="button" aria-pressed={phone} onClick={() => setPhone(true)}><Smartphone size={16} aria-hidden="true" /> Celular</button>
        </div>
        <button type="button" className="blog-btn" onClick={onClose}><X size={16} aria-hidden="true" /> Fechar pré-visualização</button>
      </header>
      <div className={`blog-preview__stage ${phone ? 'is-phone' : ''}`}>
        <iframe title="Pré-visualização" sandbox="" srcDoc={buildPage(draft, author, tagNames, minutes)} />
      </div>
    </section>,
    document.body,
  )
}
