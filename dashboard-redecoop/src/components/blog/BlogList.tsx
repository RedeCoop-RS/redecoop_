import { useEffect, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, ExternalLink, FileText, Link2, Loader2, Pencil, Search, Send, Star, StarOff, Trash2, Undo2 } from 'lucide-react'
import { TableActionsMenu } from '@/components/ui/TableActionsMenu'
import { STATUS_LABEL, type BlogAuthor, type BlogPost, type BlogResource, type BlogSearchSummary, type BlogTag } from '@/services/blog.service'
import { copyText } from './BlogPublish'
import { dateTime, plural, timeAgo } from './format'
import { postSiteUrl } from './siteLinks'
import { NO_FILTERS, type BlogListControl } from './useBlogList'

interface BlogListProps {
  resource: BlogResource
  control: BlogListControl
  tags: BlogTag[]
  authors: BlogAuthor[]
  onOpen: (id: string) => void
  onNew: () => void
}

const ORDERS = [
  ['updated_at desc', 'Editados recentemente'],
  ['published_at desc', 'Publicados recentemente'],
  ['created_at desc', 'Criados recentemente'],
  ['title asc', 'Título, de A a Z'],
]

const SEARCH_LABEL: Record<BlogSearchSummary, string> = {
  waiting: 'Avisando o Google…',
  noticed: 'Google avisado',
  indexed: 'Aparece no Google',
}

/** O Ghost publica na hora marcada. Passou disso e continua agendado: ele estava fora do ar. */
function isLate(item: BlogPost): boolean {
  return item.status === 'scheduled' && Boolean(item.publishedAt) && Date.now() - new Date(item.publishedAt!).getTime() > 5 * 60_000
}

function when(item: BlogPost): string {
  if (isLate(item)) return `devia ter entrado no ar em ${dateTime(item.publishedAt!)}. Use “Publicar agora”`
  if (item.status === 'scheduled' && item.publishedAt) return `entra no ar em ${dateTime(item.publishedAt)}`
  if (item.status === 'published') return `publicado ${timeAgo(item.publishedAt)}`
  return `editado ${timeAgo(item.updatedAt)}`
}

function byline(item: BlogPost): string {
  const authors = item.authors.map((author) => author.name).join(', ')
  const tag = item.tags[0]?.name
  return [authors && `Por ${authors}`, tag && `em ${tag}`].filter(Boolean).join(' ')
}

function Row({ item, resource, control, onOpen }: { item: BlogPost; resource: BlogResource; control: BlogListControl; onOpen: (id: string) => void }) {
  const title = item.title || 'Sem título'
  const picked = control.selected.includes(item.id)
  const search = control.list?.search?.[item.id]
  const live = resource === 'post' && item.status === 'published'
  const by = byline(item)
  return (
    <article className={`blog-row ${picked ? 'is-picked' : ''}`} aria-label={title}>
      <input
        type="checkbox"
        aria-label={`Selecionar ${title}`}
        checked={picked}
        onChange={() => control.setSelected((ids) => picked ? ids.filter((id) => id !== item.id) : [...ids, item.id])}
      />
      <button type="button" className="blog-row__main" onClick={() => onOpen(item.id)}>
        <span className="blog-row__thumb">
          {item.featureImage ? <img src={item.featureImage} alt="" loading="lazy" /> : <FileText size={20} aria-hidden="true" />}
        </span>
        <span className="blog-row__text">
          <strong>{item.featured && <Star size={14} fill="currentColor" className="blog-row__star" aria-label="Destacado" />} {title}</strong>
          <small className={isLate(item) ? 'is-bad' : undefined}>{by}{by && ' · '}{when(item)}</small>
        </span>
      </button>
      <span className="blog-row__status">
        <span className={`blog-status blog-status--${item.status}`}>{STATUS_LABEL[item.status] || item.status}</span>
        {search && (
          <small className={`blog-row__search is-${search}`}>
            {search === 'waiting' ? <Loader2 size={12} className="blog-spin" aria-hidden="true" /> : <Check size={12} aria-hidden="true" />} {SEARCH_LABEL[search]}
          </small>
        )}
      </span>
      <TableActionsMenu
        row={item}
        actions={[
          { label: 'Editar', icon: <Pencil size={15} />, onClick: () => onOpen(item.id) },
          { label: 'Ver no site', icon: <ExternalLink size={15} />, hidden: () => !live, onClick: () => window.open(postSiteUrl(item.slug), '_blank', 'noopener') },
          { label: 'Copiar link', icon: <Link2 size={15} />, hidden: () => !live, onClick: () => void copyText(postSiteUrl(item.slug)) },
          { label: 'Publicar agora', icon: <Send size={15} />, hidden: () => item.status === 'published', onClick: () => void control.act(item, 'publish') },
          { label: item.status === 'scheduled' ? 'Cancelar agendamento' : 'Despublicar', icon: <Undo2 size={15} />, hidden: () => item.status === 'draft', onClick: () => void control.act(item, 'unpublish') },
          { label: item.featured ? 'Tirar destaque' : 'Destacar no site', icon: item.featured ? <StarOff size={15} /> : <Star size={15} />, hidden: () => resource === 'page', onClick: () => void control.act(item, item.featured ? 'unfeature' : 'feature') },
          { label: 'Duplicar', icon: <Copy size={15} />, onClick: () => void control.act(item, 'duplicate') },
          { label: 'Excluir', icon: <Trash2 size={15} />, variant: 'danger', onClick: () => void control.act(item, 'delete') },
        ]}
      />
    </article>
  )
}

export function BlogList({ resource, control, tags, authors, onOpen, onNew }: BlogListProps) {
  const { filters, filter, list, loading, selected, setSelected } = control
  const [text, setText] = useState(filters.search)
  const items = list?.items || []
  const all = items.length > 0 && items.every((item) => selected.includes(item.id))
  const filtered = JSON.stringify({ ...filters, page: 1, order: '' }) !== JSON.stringify({ ...NO_FILTERS, order: '' })
  const pages = Math.max(1, list?.pagination.pages || 1)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (text !== filters.search) filter({ search: text })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [text, filters.search, filter])

  return (
    <section className="blog-card" aria-label={resource === 'page' ? 'Páginas' : 'Posts'} aria-busy={loading}>
      <div className="blog-filters">
        <label className="blog-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" aria-label="Buscar no blog" value={text} placeholder="Buscar pelo título" onChange={(event) => setText(event.target.value)} />
        </label>
        <select aria-label="Status" value={filters.status} onChange={(event) => filter({ status: event.target.value })}>
          <option value="all">Todos</option>
          <option value="draft">Rascunhos</option>
          <option value="scheduled">Agendados</option>
          <option value="published">Publicados</option>
        </select>
        <select aria-label="Filtrar por tag" value={filters.tag} onChange={(event) => filter({ tag: event.target.value })}>
          <option value="">Todas as tags</option>
          {tags.map((tag) => <option key={tag.slug} value={tag.slug}>{tag.name}</option>)}
        </select>
        {authors.length > 1 && (
          <select aria-label="Filtrar por autor" value={filters.author} onChange={(event) => filter({ author: event.target.value })}>
            <option value="">Todos os autores</option>
            {authors.map((author) => <option key={author.slug} value={author.slug}>{author.name}</option>)}
          </select>
        )}
        <select aria-label="Ordenar" value={filters.order} onChange={(event) => filter({ order: event.target.value })}>
          {ORDERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>

      {items.length > 0 && (
        <div className="blog-list__head">
          <label>
            <input type="checkbox" aria-label="Selecionar todos" checked={all} onChange={() => setSelected(all ? [] : items.map((item) => item.id))} />
            {selected.length ? plural(selected.length, 'selecionado', 'selecionados') : plural(list?.pagination.total || 0, resource === 'page' ? 'página' : 'post', resource === 'page' ? 'páginas' : 'posts')}
          </label>
          {selected.length > 0 && (
            <div className="blog-bulk" role="toolbar" aria-label="Ações em massa">
              <button type="button" className="blog-link" onClick={() => void control.bulk('publish')}>Publicar</button>
              <button type="button" className="blog-link" onClick={() => void control.bulk('unpublish')}>Despublicar</button>
              <button type="button" className="blog-link is-danger" onClick={() => void control.bulk('delete')}>Excluir</button>
            </div>
          )}
        </div>
      )}

      {!list && loading && <p className="blog-empty"><Loader2 size={22} className="blog-spin" aria-hidden="true" /> Carregando…</p>}
      {list && items.length === 0 && (
        <div className="blog-empty">
          <FileText size={30} aria-hidden="true" />
          {filtered ? (
            <>
              <p>Nada encontrado com esses filtros.</p>
              <button type="button" className="blog-btn" onClick={() => { setText(''); filter(NO_FILTERS) }}>Limpar filtros</button>
            </>
          ) : (
            <>
              <p>{resource === 'page' ? 'Nenhuma página ainda.' : 'Nenhum post ainda. Que tal escrever o primeiro?'}</p>
              <button type="button" className="blog-btn blog-btn--primary" onClick={onNew}>{resource === 'page' ? 'Nova página' : 'Escrever o primeiro post'}</button>
            </>
          )}
        </div>
      )}
      {items.map((item) => <Row key={item.id} item={item} resource={resource} control={control} onOpen={onOpen} />)}

      {pages > 1 && (
        <footer className="blog-pager">
          <button type="button" className="blog-btn" disabled={filters.page <= 1} onClick={() => filter({ page: filters.page - 1 })}><ChevronLeft size={16} aria-hidden="true" /> Anterior</button>
          <span>Página {filters.page} de {pages}</span>
          <button type="button" className="blog-btn" disabled={filters.page >= pages} onClick={() => filter({ page: filters.page + 1 })}>Próxima <ChevronRight size={16} aria-hidden="true" /></button>
        </footer>
      )}
    </section>
  )
}
