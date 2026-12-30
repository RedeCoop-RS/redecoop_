import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Check, Circle, CircleAlert, ExternalLink, Loader2 } from 'lucide-react'
import { blogErrorMessage, blogService, type BlogSearchStep, type BlogSearchView } from '@/services/blog.service'
import { dateTime, timeAgo } from './format'
import { searchConsoleInspectUrl } from './siteLinks'

const LABEL: Record<BlogSearchStep['key'], Partial<Record<BlogSearchStep['state'], string>> & { done: string }> = {
  page: { done: 'Página no ar', waiting: 'Colocando a página no ar…' },
  listed: { done: 'No mapa do site e no feed que o Google lê', waiting: 'Entrando no mapa do site…' },
  google: { done: 'Google avisado', waiting: 'Avisando o Google…', failed: 'O aviso ao Google falhou', off: 'Google ainda não avisado' },
  indexnow: { done: 'Bing e outros avisados', waiting: 'Avisando o Bing…', failed: 'O aviso ao Bing falhou', off: 'Bing ainda não avisado' },
  indexed: { done: 'Já aparece no Google', waiting: 'Esperando o Google mostrar nos resultados', off: 'Aparecer nos resultados: o Google decide quando' },
}

const ICON = { done: Check, waiting: Loader2, failed: CircleAlert, off: Circle }

function Step({ step }: { step: BlogSearchStep }) {
  // O último passo depende do Google e pode levar dias: não faz sentido girar.
  const spinning = step.state === 'waiting' && step.key !== 'indexed'
  const Icon = step.state === 'waiting' && !spinning ? Circle : ICON[step.state]
  const detail = step.state === 'done' ? (step.at ? timeAgo(step.at) : null) : step.detail
  return (
    <li className={`blog-step blog-step--${step.state}`}>
      <Icon size={18} aria-hidden="true" className={spinning ? 'blog-spin' : undefined} />
      <span>
        {LABEL[step.key][step.state] || LABEL[step.key].done}
        {detail && <small>{detail}</small>}
      </span>
    </li>
  )
}

/** Acompanha o post do clique em Publicar até o Google. `version` muda quando o post é salvo de novo. */
export function BlogSearchStatus({ postId, version }: { postId: string; version: string }) {
  const [view, setView] = useState<BlogSearchView | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setView(await blogService.searchStatus(postId))
      setError('')
    } catch (cause) {
      setError(blogErrorMessage(cause))
    }
  }, [postId])

  useEffect(() => {
    void load()
  }, [load, version])

  // Rápido enquanto o post está subindo; a cada 10 s no minuto em que "Avisar de novo" espera;
  // devagar quando só falta o Google.
  const resting = Boolean(view?.enabled && !view.canNotify && !view.nextAt)
  const wait = error ? 10_000 : view?.enabled ? (view.pending ? 2000 : resting ? 10_000 : 60_000) : 0
  useEffect(() => {
    if (!wait) return
    const timer = window.setTimeout(() => void load(), wait)
    return () => window.clearTimeout(timer)
  }, [wait, view, error, load])

  async function again() {
    setBusy(true)
    try {
      setView(await blogService.notifySearch(postId))
      toast.success('Aviso enviado de novo.')
    } catch (cause) {
      toast.error(blogErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  if (error) return <p className="blog-note blog-note--bad">{error}</p>
  if (!view) return <p className="blog-note"><Loader2 size={16} className="blog-spin" aria-hidden="true" /> Conferindo…</p>
  if (!view.enabled) return <p className="blog-note">{view.reason}</p>
  const indexed = view.steps.find((step) => step.key === 'indexed')?.state === 'done'
  return (
    <div className="blog-steps">
      <ul aria-label="Situação no Google">
        {view.steps.map((step) => <Step key={step.key} step={step} />)}
      </ul>
      {view.nextAt && <p className="blog-hint">Post editado agora há pouco: o próximo aviso sai {dateTime(view.nextAt)}.</p>}
      {!indexed && <p className="blog-hint">O aviso sai na hora. Mostrar nos resultados é decisão do Google, que fala em alguns dias a algumas semanas.</p>}
      <div className="blog-steps__actions">
        <button type="button" className="blog-link" disabled={busy || !view.canNotify} onClick={() => void again()}>Avisar de novo</button>
        {view.url && (
          <a className="blog-link" href={searchConsoleInspectUrl(view.url)} target="_blank" rel="noopener noreferrer">
            Pedir indexação no Google <ExternalLink size={13} aria-hidden="true" />
          </a>
        )}
      </div>
    </div>
  )
}
