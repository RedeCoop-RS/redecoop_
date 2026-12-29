import { useState } from 'react'
import toast from 'react-hot-toast'
import { CalendarClock, CheckCircle2, Copy, ExternalLink, Send } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { BlogSearchStatus } from './BlogSearchStatus'
import { BlogSeoTips, BlogSerp, seoTips } from './BlogSeoPreview'
import type { BlogDraft } from './draft'
import { dateTime, fromLocalInput, toLocalInput } from './format'
import { postSiteUrl } from './siteLinks'
import type { PublishWhen } from './useBlogDraft'

interface BlogPublishProps {
  draft: BlogDraft
  onPublish: (when: PublishWhen) => Promise<BlogDraft | null>
  onClose: () => void
}

function tomorrowAtNine(): string {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(9, 0, 0, 0)
  return toLocalInput(date.toISOString())
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success('Link copiado.')
  } catch {
    toast.error('O navegador não deixou copiar. Selecione o endereço e copie.')
  }
}

export function BlogPublish({ draft, onPublish, onClose }: BlogPublishProps) {
  const isPost = draft.resource === 'post'
  const wasLive = draft.status === 'draft' && Boolean(draft.publishedAt) && new Date(draft.publishedAt).getTime() < Date.now()
  const [mode, setMode] = useState<PublishWhen['mode']>('now')
  const [at, setAt] = useState(tomorrowAtNine)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const iso = fromLocalInput(at)
  const late = mode === 'schedule' && (!iso || new Date(iso).getTime() < Date.now() + 60_000)

  async function publish() {
    setBusy(true)
    const result = await onPublish(mode === 'schedule' ? { mode, at: iso } : { mode })
    setBusy(false)
    if (result) setDone(true)
    else onClose()
  }

  if (done) {
    const url = postSiteUrl(draft.slug)
    const scheduled = draft.status === 'scheduled'
    return (
      <Modal open onClose={onClose} size="md">
        <div className="blog-done">
          {scheduled ? <CalendarClock size={40} aria-hidden="true" /> : <CheckCircle2 size={40} aria-hidden="true" />}
          <h2>{scheduled ? 'Agendado!' : 'Publicado!'}</h2>
          {scheduled ? (
            <p>Entra no ar em <strong>{dateTime(draft.publishedAt)}</strong>. Pode fechar tudo: na hora marcada o post sobe e o Google é avisado sozinho.</p>
          ) : (
            <p>{isPost ? 'Seu post está indo para o site. Acompanhe aqui:' : 'A página foi publicada no Ghost.'}</p>
          )}
          {!scheduled && isPost && <BlogSearchStatus postId={draft.id!} version={draft.updatedAt} />}
          {isPost && (
            <div className="blog-done__link">
              <input readOnly aria-label="Endereço do post no site" value={url} onFocus={(event) => event.target.select()} />
              <button type="button" className="blog-btn" onClick={() => void copyText(url)}><Copy size={16} aria-hidden="true" /> Copiar</button>
              {!scheduled && <a className="blog-btn blog-btn--primary" href={url} target="_blank" rel="noopener noreferrer">Ver no site <ExternalLink size={15} aria-hidden="true" /></a>}
            </div>
          )}
          <button type="button" className="blog-link" onClick={onClose}>Continuar no editor</button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal open onClose={onClose} title={isPost ? 'Publicar o post' : 'Publicar a página'} size="md">
      <div className="blog-publish">
        <fieldset>
          <legend>Quando?</legend>
          <label className="blog-option">
            <input type="radio" name="quando" checked={mode === 'now'} onChange={() => setMode('now')} />
            <span>Agora<small>Aparece no site em menos de 1 minuto.</small></span>
          </label>
          {wasLive && (
            <label className="blog-option">
              <input type="radio" name="quando" checked={mode === 'keep'} onChange={() => setMode('keep')} />
              <span>Agora, com a data de antes<small>Volta para o lugar dele no blog: {dateTime(draft.publishedAt)}.</small></span>
            </label>
          )}
          <label className="blog-option">
            <input type="radio" name="quando" checked={mode === 'schedule'} onChange={() => setMode('schedule')} />
            <span>Agendar<small>Sobe sozinho no dia e na hora que você escolher.</small></span>
          </label>
          {mode === 'schedule' && (
            <div className="blog-field blog-publish__when">
              <input type="datetime-local" aria-label="Dia e hora" value={at} min={toLocalInput(new Date().toISOString())} onChange={(event) => setAt(event.target.value)} />
              {late && <span className="blog-hint blog-hint--bad" role="alert">Escolha um horário daqui para a frente.</span>}
            </div>
          )}
        </fieldset>
        {isPost && (
          <div className="blog-publish__google">
            <h3>Como vai aparecer no Google</h3>
            <BlogSerp draft={draft} />
            <BlogSeoTips tips={seoTips(draft)} />
          </div>
        )}
        <div className="blog-publish__actions">
          <button type="button" className="blog-btn" onClick={onClose}>Voltar ao texto</button>
          <button type="button" className="blog-btn blog-btn--primary" disabled={busy || late} onClick={() => void publish()}>
            {mode === 'schedule' ? <CalendarClock size={16} aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
            {busy ? 'Enviando…' : mode === 'schedule' ? (late ? 'Agendar' : `Agendar para ${dateTime(iso)}`) : 'Publicar agora'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
