import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { useModal } from '@/contexts/ModalContext'
import { ApiError } from '@/lib/api'
import { blogErrorMessage, blogService, type BlogPost, type BlogResource, type BlogStatus } from '@/services/blog.service'
import {
  clearBackup,
  draftFromPost,
  emptyDraft,
  isBlank,
  isDirty,
  readBackup,
  statusOf,
  toWrite,
  writeBackup,
  type BlogBackup,
  type BlogDraft,
  type BlogDraftFields,
} from './draft'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

/** `keep`: post que já esteve no ar volta com a data de antes. */
export type PublishWhen = { mode: 'now' } | { mode: 'keep' } | { mode: 'schedule'; at: string }

const AUTOSAVE_MS = 1500
const RETRY_MS = 10_000

/** Um post aberto para escrever: carregar, salvar sozinho, publicar e sair sem perder nada. */
export function useBlogDraft() {
  const { confirm } = useModal()
  const [draft, setDraft] = useState<BlogDraft | null>(null)
  const [loading, setLoading] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [saveError, setSaveError] = useState('')
  const [backup, setBackup] = useState<BlogBackup | null>(null)
  const current = useRef<BlogDraft | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const opening = useRef(0)

  const put = useCallback((next: BlogDraft | null) => {
    current.current = next
    setDraft(next)
  }, [])

  const show = useCallback((next: BlogDraft) => {
    setSaveState('idle')
    setSaveError('')
    setBackup(readBackup(next))
    put(next)
  }, [put])

  const change = useCallback((patch: Partial<BlogDraftFields>) => {
    const now = current.current
    if (!now) return
    const rev = now.rev + 1
    put({
      ...now,
      ...patch,
      rev,
      htmlRev: 'html' in patch ? rev : now.htmlRev,
      // Escreveu um endereço próprio: ele para de seguir o título. Apagou: volta a seguir.
      autoSlug: 'slug' in patch ? !patch.slug && now.status === 'draft' : now.autoSlug,
    })
  }, [put])

  /** Junta o que voltou do Ghost com o que foi digitado enquanto salvava. */
  const adopt = useCallback((sent: BlogDraft, post: BlogPost) => {
    const now = current.current
    if (!now || now.key !== sent.key) return null
    const slugUntouched = now.autoSlug || now.slug === sent.slug
    const next: BlogDraft = {
      ...now,
      id: post.id,
      updatedAt: post.updatedAt,
      status: statusOf(post),
      captionHtml: post.featureImageCaption || '',
      slug: slugUntouched ? post.slug : now.slug,
      publishedAt: now.publishedAt === sent.publishedAt ? post.publishedAt || '' : now.publishedAt,
      autoSlug: now.autoSlug && statusOf(post) === 'draft',
      savedRev: sent.rev,
      conflict: false,
    }
    put(next)
    if (!isDirty(next)) {
      clearBackup(next)
      clearBackup(sent)
    }
    return next
  }, [put])

  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(task, task)
    queue.current = run.catch(() => undefined)
    return run
  }, [])

  const fail = useCallback((error: unknown, quiet: boolean) => {
    const message = blogErrorMessage(error)
    setSaveState('error')
    setSaveError(message)
    if (error instanceof ApiError && error.status === 409 && current.current) put({ ...current.current, conflict: true })
    else if (!quiet) toast.error(message)
    return null
  }, [put])

  /** Guarda o que falta. Devolve o rascunho salvo, ou null se não deu. */
  const save = useCallback((options: { quiet?: boolean; status?: BlogStatus } = {}) => enqueue(async () => {
    const sent = current.current
    if (!sent) return null
    if (sent.id && !isDirty(sent) && !options.status) return sent
    setSaveState('saving')
    try {
      const body = { ...toWrite(sent), ...(options.status ? { status: options.status } : {}) }
      if (body.status === 'draft') delete body.publishedAt
      const post = sent.id ? await blogService.update(sent.id, body) : await blogService.create(body)
      setSaveState('saved')
      setSaveError('')
      return adopt(sent, post)
    } catch (error) {
      return fail(error, Boolean(options.quiet))
    }
  }), [adopt, enqueue, fail])

  // Rascunho salva sozinho. Publicado e agendado só mudam no site com o botão Atualizar.
  const pending = Boolean(draft && isDirty(draft) && draft.status === 'draft' && !draft.conflict && !isBlank(draft))
  const rev = draft?.rev
  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(() => void save({ quiet: true }), saveState === 'error' ? RETRY_MS : AUTOSAVE_MS)
    return () => window.clearTimeout(timer)
  }, [pending, rev, save, saveState])

  const dirty = Boolean(draft && isDirty(draft) && !isBlank(draft))
  useEffect(() => {
    if (!dirty) return
    const timer = window.setTimeout(() => current.current && isDirty(current.current) && writeBackup(current.current), 400)
    return () => window.clearTimeout(timer)
  }, [dirty, rev])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      if (current.current) writeBackup(current.current)
      event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const open = useCallback(async (id: string, resource: BlogResource): Promise<boolean> => {
    const turn = (opening.current += 1)
    setLoading(true)
    try {
      const post = await blogService.read(id, resource)
      if (turn === opening.current) show(draftFromPost(post))
      return true
    } catch (error) {
      toast.error(blogErrorMessage(error))
      return false
    } finally {
      if (turn === opening.current) setLoading(false)
    }
  }, [show])

  const start = useCallback((resource: BlogResource, authorId?: string) => {
    opening.current += 1
    setLoading(false)
    show(emptyDraft(resource, authorId))
  }, [show])

  const close = useCallback(() => {
    opening.current += 1
    setLoading(false)
    setBackup(null)
    put(null)
  }, [put])

  /** Pode sair? Rascunho é salvo antes; post no ar com mudança pendente pergunta. */
  const leave = useCallback(async (): Promise<boolean> => {
    const now = current.current
    if (!now || isBlank(now) || !isDirty(now)) return true
    if (now.status === 'draft' && !now.conflict) {
      if (await save({ quiet: true })) return true
      return confirm({
        title: 'Não deu para salvar',
        message: 'O rascunho não foi salvo no Ghost. Fica uma cópia neste navegador, e o painel oferece ela quando você abrir o post de novo.',
        confirmLabel: 'Sair mesmo assim',
        cancelLabel: 'Continuar aqui',
      })
    }
    const go = await confirm({
      title: 'Sair sem atualizar?',
      message: 'As mudanças deste post ainda não foram para o site. Se sair agora, elas são descartadas.',
      confirmLabel: 'Descartar e sair',
      cancelLabel: 'Continuar editando',
      variant: 'danger',
    })
    if (go) clearBackup(now)
    return go
  }, [confirm, save])

  const act = useCallback(async (send: (now: BlogDraft & { id: string }) => Promise<BlogPost>) => {
    const saved = await save()
    if (!saved?.id) return null
    return enqueue(async () => {
      const now = current.current
      if (!now?.id) return null
      try {
        return adopt(now, await send(now as BlogDraft & { id: string }))
      } catch (error) {
        return fail(error, false)
      }
    })
  }, [adopt, enqueue, fail, save])

  const publish = useCallback((when: PublishWhen) => act((now) => {
    const body = { resource: now.resource, updatedAt: now.updatedAt }
    if (when.mode === 'schedule') return blogService.schedule(now.id, { ...body, publishedAt: when.at })
    return blogService.publish(now.id, when.mode === 'now' && now.publishedAt ? { ...body, publishedAt: new Date().toISOString() } : body)
  }), [act])

  const unpublish = useCallback(async () => {
    const now = current.current
    if (!now) return
    const scheduled = now.status === 'scheduled'
    const go = await confirm(scheduled
      ? { title: 'Cancelar agendamento?', message: 'O post volta a ser rascunho e não entra mais no ar sozinho.', confirmLabel: 'Cancelar agendamento', cancelLabel: 'Manter' }
      : { title: 'Despublicar?', message: 'O post sai do site agora e volta a ser rascunho. O link dele para de funcionar.', confirmLabel: 'Despublicar', cancelLabel: 'Manter no ar', variant: 'danger' })
    if (go && await save({ status: 'draft' })) toast.success(scheduled ? 'Agendamento cancelado. Voltou para rascunho.' : 'O post saiu do site e voltou para rascunho.')
  }, [confirm, save])

  /** Na fila dos salvamentos: um que esteja no meio criaria o post de novo depois de excluído. */
  const remove = useCallback(() => enqueue(async () => {
    const now = current.current
    if (!now) return
    if (now.id) await blogService.remove(now.id, now.resource)
    clearBackup(now)
    put(null)
  }), [enqueue, put])

  const reload = useCallback(async () => {
    const now = current.current
    if (!now?.id) return
    clearBackup(now)
    if (await open(now.id, now.resource)) toast.success('Versão mais nova carregada.')
  }, [open])

  const restore = useCallback(() => {
    const now = current.current
    if (!now || !backup) return
    const rev = now.rev + 1
    // Chave nova: o editor precisa recarregar o texto recuperado.
    put({ ...now, ...backup.fields, key: `${now.key}+`, rev, htmlRev: rev, autoSlug: now.autoSlug && backup.fields.slug === now.slug })
    setBackup(null)
  }, [backup, put])

  const discard = useCallback(() => {
    if (current.current) clearBackup(current.current)
    setBackup(null)
  }, [])

  return {
    draft,
    loading,
    saveState,
    saveError,
    backup,
    change,
    save,
    open,
    start,
    close,
    leave,
    publish,
    unpublish,
    remove,
    reload,
    restore,
    discard,
  }
}

export type BlogDraftControl = ReturnType<typeof useBlogDraft>
