import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ExternalLink, Loader2, Plus, Settings2 } from 'lucide-react'
import { BlogConnection } from '@/components/blog/BlogConnection'
import { BlogList } from '@/components/blog/BlogList'
import { BlogTags } from '@/components/blog/BlogTags'
import { BlogWriter } from '@/components/blog/BlogWriter'
import { WriterGuard } from '@/components/blog/WriterGuard'
import { blogSiteUrl } from '@/components/blog/siteLinks'
import { useBlogDraft } from '@/components/blog/useBlogDraft'
import { useBlogList } from '@/components/blog/useBlogList'
import { blogErrorMessage, blogService, type BlogAuthor, type BlogConnection as Connection, type BlogTag } from '@/services/blog.service'

type Tab = 'posts' | 'paginas' | 'tags'

const TABS: Array<[Tab, string]> = [['posts', 'Posts'], ['paginas', 'Páginas'], ['tags', 'Tags']]
const NEW_LABEL: Record<Tab, string> = { posts: 'Novo post', paginas: 'Nova página', tags: 'Nova tag' }

export function BlogPage() {
  const [params, setParams] = useSearchParams()
  const asked = params.get('aba')
  const tab: Tab = asked === 'paginas' || asked === 'tags' ? asked : 'posts'
  const resource = tab === 'paginas' ? 'page' : 'post'
  // O post aberto fica no endereço: dá para recarregar, voltar pelo navegador e mandar o link.
  const wanted = params.get('editar') || (params.has('novo') ? 'novo' : null)

  const [connection, setConnection] = useState<Connection | null>(null)
  const [tags, setTags] = useState<BlogTag[]>([])
  const [authors, setAuthors] = useState<BlogAuthor[]>([])
  const [connecting, setConnecting] = useState(false)
  const [editingTag, setEditingTag] = useState<BlogTag | 'nova' | null>(null)
  const ready = Boolean(connection?.connected)
  const list = useBlogList(resource, ready && tab !== 'tags')
  const writer = useBlogDraft()
  const { draft } = writer

  const loadTags = useCallback(async () => {
    setTags(await blogService.tags())
  }, [])

  const connect = useCallback(async () => {
    try {
      const view = await blogService.connection()
      setConnection(view)
      if (!view.connected) return setConnecting(true)
      const [nextTags, nextAuthors] = await Promise.all([blogService.tags(), blogService.authors()])
      setTags(nextTags)
      setAuthors(nextAuthors)
    } catch (error) {
      toast.error(blogErrorMessage(error))
    }
  }, [])

  useEffect(() => {
    void connect()
  }, [connect])

  const go = useCallback((next: { editar?: string; novo?: boolean; aba?: Tab }, replace = false) => {
    const query = new URLSearchParams()
    const target = next.aba ?? tab
    if (target !== 'posts') query.set('aba', target)
    if (next.editar) query.set('editar', next.editar)
    if (next.novo) query.set('novo', '1')
    setParams(query, { replace })
  }, [setParams, tab])

  // Abre, troca ou fecha o editor conforme o endereço, inclusive com o botão Voltar do navegador.
  const { open, start, close, leave } = writer
  const state = useRef({ draft, authors, go, reload: list.load })
  state.current = { draft, authors, go, reload: list.load }
  useEffect(() => {
    if (!ready) return
    let cancelled = false
    void (async () => {
      const now = state.current.draft
      const current = now ? now.id || 'novo' : null
      if (current === wanted) return
      if (now && !(await leave())) {
        state.current.go(now.id ? { editar: now.id } : { novo: true })
        return
      }
      if (cancelled) return
      if (now) void state.current.reload(true)
      if (!wanted) close()
      else if (wanted === 'novo') start(resource, state.current.authors[0]?.id)
      else if (!(await open(wanted, resource)) && !cancelled) state.current.go({}, true)
    })()
    return () => {
      cancelled = true
    }
  }, [ready, wanted, resource, open, start, close, leave])

  // Primeiro salvamento: o endereço passa a apontar para o rascunho criado.
  const draftId = draft?.id
  useEffect(() => {
    if (draftId && wanted === 'novo') state.current.go({ editar: draftId }, true)
  }, [draftId, wanted])

  function create() {
    if (tab === 'tags') setEditingTag('nova')
    else go({ novo: true })
  }

  return (
    <div className="blog">
      <header className="blog-head">
        <div>
          <h1 className="page-title">Blog</h1>
          <p>
            {!connection && 'Conectando ao Ghost…'}
            {connection?.connected && <><span className="blog-dot" aria-hidden="true" /> Conectado · {connection.site?.title || 'Ghost'}</>}
            {connection && !connection.connected && <span className="blog-head__bad">{connection.error || 'Falta conectar o Ghost.'}</span>}
          </p>
        </div>
        <div className="blog-head__actions">
          <a className="blog-btn" href={blogSiteUrl()} target="_blank" rel="noopener noreferrer">Ver site <ExternalLink size={15} aria-hidden="true" /></a>
          <button type="button" className="blog-btn" onClick={() => setConnecting(true)}><Settings2 size={16} aria-hidden="true" /> Conexão</button>
          <button type="button" className="blog-btn blog-btn--primary" disabled={!ready} onClick={create}><Plus size={17} aria-hidden="true" /> {NEW_LABEL[tab]}</button>
        </div>
      </header>

      <nav className="blog-tabs" aria-label="Seções do blog">
        {TABS.map(([value, label]) => (
          <button key={value} type="button" aria-current={tab === value ? 'page' : undefined} onClick={() => go({ aba: value })}>{label}</button>
        ))}
      </nav>

      {tab === 'paginas' && <p className="blog-note">As páginas ficam guardadas no Ghost, mas o site da RedeCoop mostra só os posts. Para publicar no site, use a aba Posts.</p>}
      {!connection && <p className="blog-empty"><Loader2 size={22} className="blog-spin" aria-hidden="true" /> Carregando…</p>}
      {ready && tab !== 'tags' && (
        <BlogList key={resource} resource={resource} control={list} tags={tags} authors={authors} onOpen={(id) => go({ editar: id })} onNew={create} />
      )}
      {ready && tab === 'tags' && (
        <BlogTags
          tags={tags}
          editing={editingTag}
          onEdit={setEditingTag}
          onChanged={loadTags}
          onShowPosts={(tag) => { list.filter({ tag: tag.slug, status: 'all', search: '' }); go({ aba: 'posts' }) }}
        />
      )}

      {connecting && <BlogConnection connection={connection} onClose={() => setConnecting(false)} onSaved={() => void connect()} />}
      {writer.loading && !draft && <div className="blog-writer blog-writer--loading"><Loader2 size={28} className="blog-spin" aria-label="Abrindo" /></div>}
      {draft && (
        <WriterGuard key={draft.key}>
          <BlogWriter
            control={writer}
            draft={draft}
            tags={tags}
            authors={authors}
            onTagCreated={(tag) => setTags((current) => [...current, tag].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')))}
            onBack={() => go({})}
            onGone={(openId) => { close(); void list.load(true); go(openId ? { editar: openId } : {}, true) }}
          />
        </WriterGuard>
      )}
    </div>
  )
}
