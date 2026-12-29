import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import toast from 'react-hot-toast'
import { Copy, Loader2, Trash2, X } from 'lucide-react'
import { blogErrorMessage, blogService, VISIBILITY_LABEL, type BlogAuthor, type BlogTag, type BlogVisibility } from '@/services/blog.service'
import { BlogSearchStatus } from './BlogSearchStatus'
import { BlogSeoTips, BlogSerp, seoTips } from './BlogSeoPreview'
import { isBlank, slugOf, type BlogDraft, type BlogDraftFields } from './draft'
import { IMAGE_ACCEPT, imageFiles } from './editor/imageFile'
import { fromLocalInput, toLocalInput } from './format'
import { postSitePrefix } from './siteLinks'

interface BlogPostSettingsProps {
  draft: BlogDraft
  tags: BlogTag[]
  authors: BlogAuthor[]
  onChange: (patch: Partial<BlogDraftFields>) => void
  onUpload: (file: File) => Promise<string>
  onTagCreated: (tag: BlogTag) => void
  onDuplicate: () => void
  onDelete: () => void
  onClose: () => void
}

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="blog-field">
      <span className="blog-field__label">{label}</span>
      {children}
      {hint && <span className="blog-hint">{hint}</span>}
    </label>
  )
}

const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/** Digita, escolhe ou cria. Enter confirma, Backspace tira a última. */
function TagField({ tags, value, onChange, onCreated }: {
  tags: BlogTag[]
  value: string[]
  onChange: (ids: string[]) => void
  onCreated: (tag: BlogTag) => void
}) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const chosen = value.map((id) => tags.find((tag) => tag.id === id)).filter((tag): tag is BlogTag => Boolean(tag))
  const free = tags.filter((tag) => !value.includes(tag.id) && plain(tag.name).includes(plain(text)))
  const exact = tags.some((tag) => plain(tag.name) === plain(text))
  const canCreate = Boolean(text.trim()) && !exact
  const count = Math.min(free.length, 8) + (canCreate ? 1 : 0)

  useEffect(() => setActive(0), [text])

  function add(id: string) {
    onChange([...value, id])
    setText('')
    setOpen(false)
    inputRef.current?.focus()
  }

  async function create() {
    setBusy(true)
    try {
      const tag = await blogService.createTag({ name: text.trim() })
      onCreated(tag)
      add(tag.id)
    } catch (error) {
      toast.error(blogErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  function pick(index: number) {
    const tag = free.slice(0, 8)[index]
    if (tag) add(tag.id)
    else if (canCreate && !busy) void create()
  }

  function keys(event: KeyboardEvent) {
    if (event.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
    else if (event.key === 'ArrowDown') {
      if (open) setActive((index) => (index + 1) % Math.max(1, count))
      setOpen(true)
    }
    else if (event.key === 'ArrowUp') setActive((index) => (index - 1 + count) % Math.max(1, count))
    else if (event.key === 'Escape') setOpen(false)
    else if (open && (event.key === 'Enter' || (event.key === ',' && text.trim()))) pick(active)
    else return
    event.preventDefault()
  }

  return (
    <div className="blog-field blog-field--tags">
      <span className="blog-field__label" id="blog-tags-label">Tags</span>
      <div className="blog-tokens" onClick={() => { inputRef.current?.focus(); setOpen(true) }}>
        {chosen.map((tag) => (
          <span key={tag.id} className="blog-token">
            {tag.name}
            <button type="button" aria-label={`Tirar a tag ${tag.name}`} onClick={(event) => { event.stopPropagation(); onChange(value.filter((id) => id !== tag.id)) }}><X size={13} /></button>
          </span>
        ))}
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={open}
          aria-labelledby="blog-tags-label"
          aria-controls="blog-tags-options"
          value={text}
          placeholder={chosen.length ? '' : 'Escolha ou crie uma tag'}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(event) => { setText(event.target.value); setOpen(true) }}
          onKeyDown={keys}
        />
        {busy && <Loader2 size={16} className="blog-spin" aria-label="Criando" />}
      </div>
      {open && count > 0 && (
        <div className="blog-options" id="blog-tags-options" role="listbox" onMouseDown={(event) => event.preventDefault()}>
          {free.slice(0, 8).map((tag, index) => (
            <button key={tag.id} type="button" role="option" aria-selected={index === active} onMouseEnter={() => setActive(index)} onClick={() => add(tag.id)}>{tag.name}</button>
          ))}
          {canCreate && (
            <button type="button" role="option" aria-selected={active === Math.min(free.length, 8)} onClick={() => void create()}>Criar a tag “{text.trim()}”</button>
          )}
        </div>
      )}
    </div>
  )
}

function ImageField({ label, value, onChange, onUpload }: { label: string; value: string; onChange: (url: string) => void; onUpload: (file: File) => Promise<string> }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="blog-field">
      <span className="blog-field__label">{label}</span>
      {value && <img className="blog-social-image" src={value} alt="" />}
      <span className="blog-field__row">
        <label className="blog-btn">
          {busy ? 'Enviando…' : value ? 'Trocar' : 'Escolher imagem'}
          <input
            type="file"
            hidden
            accept={IMAGE_ACCEPT}
            aria-label={label}
            disabled={busy}
            onChange={async (event) => {
              const [file] = imageFiles(event.target.files)
              event.target.value = ''
              if (!file) return
              setBusy(true)
              await onUpload(file).then(onChange, () => undefined)
              setBusy(false)
            }}
          />
        </label>
        {value && <button type="button" className="blog-link" onClick={() => onChange('')}>Remover</button>}
      </span>
    </div>
  )
}

export function BlogPostSettings({ draft, tags, authors, onChange, onUpload, onTagCreated, onDuplicate, onDelete, onClose }: BlogPostSettingsProps) {
  const isPost = draft.resource === 'post'
  const live = draft.status === 'published'
  const slug = slugOf(draft)

  return (
    <aside className="blog-settings" aria-label="Configurações do post">
      <header className="blog-settings__head">
        <h2>{isPost ? 'Configurações do post' : 'Configurações da página'}</h2>
        <button type="button" className="blog-tool" aria-label="Fechar configurações" onClick={onClose}><X size={18} /></button>
      </header>

      {live && isPost && (
        <section className="blog-settings__block">
          <h3>Situação no Google</h3>
          <BlogSearchStatus postId={draft.id!} version={draft.updatedAt} />
        </section>
      )}

      <section className="blog-settings__block">
        <Field
          label="Endereço do post"
          hint={live ? 'Mudar o endereço de um post que já está no ar quebra os links que as pessoas já têm.' : undefined}
        >
          <span className="blog-prefixed">
            <span>{postSitePrefix()}</span>
            <input aria-label="Endereço do post" value={slug} maxLength={185} placeholder="gerado-pelo-titulo" onChange={(event) => onChange({ slug: event.target.value })} />
          </span>
        </Field>

        {draft.status !== 'draft' && (
          <Field label={live ? 'Data de publicação' : 'Entra no ar em'}>
            <input
              type="datetime-local"
              aria-label="Data de publicação"
              value={toLocalInput(draft.publishedAt)}
              onChange={(event) => event.target.value && onChange({ publishedAt: fromLocalInput(event.target.value) })}
            />
          </Field>
        )}

        <TagField tags={tags} value={draft.tagIds} onChange={(tagIds) => onChange({ tagIds })} onCreated={onTagCreated} />

        {authors.length > 1 && (
          <fieldset className="blog-field">
            <legend className="blog-field__label">Autor</legend>
            <div className="blog-choices">
              {authors.map((author) => {
                const on = draft.authorIds.includes(author.id)
                return (
                  <button
                    key={author.id}
                    type="button"
                    aria-pressed={on}
                    // Sempre fica pelo menos um autor.
                    onClick={() => onChange({ authorIds: on ? (draft.authorIds.length > 1 ? draft.authorIds.filter((id) => id !== author.id) : draft.authorIds) : [...draft.authorIds, author.id] })}
                  >
                    {author.name}
                  </button>
                )
              })}
            </div>
          </fieldset>
        )}

        {isPost && (
          <label className="blog-toggle">
            <span>
              Destacar no site
              <small>Aparece primeiro na página inicial.</small>
            </span>
            <input type="checkbox" role="switch" aria-label="Destacar no site" checked={draft.featured} onChange={(event) => onChange({ featured: event.target.checked })} />
          </label>
        )}
      </section>

      {isPost && (
        <section className="blog-settings__block">
          <h3>Google e redes sociais</h3>
          <BlogSerp draft={draft} />
          {!isBlank(draft) && <BlogSeoTips tips={seoTips(draft)} />}
          <details className="blog-more">
            <summary>Mudar o que aparece no Google</summary>
            <Field label="Título no Google" hint="Vazio: usa o título do post.">
              <input value={draft.metaTitle} maxLength={300} placeholder={draft.title} onChange={(event) => onChange({ metaTitle: event.target.value })} />
            </Field>
            <Field label="Descrição no Google" hint="Vazio: usa o resumo do post.">
              <textarea rows={3} value={draft.metaDescription} maxLength={500} placeholder={draft.customExcerpt} onChange={(event) => onChange({ metaDescription: event.target.value })} />
            </Field>
          </details>
          <details className="blog-more">
            <summary>Mudar o que aparece no WhatsApp e no Facebook</summary>
            <Field label="Título nas redes" hint="Vazio: usa o título do post.">
              <input value={draft.ogTitle} maxLength={300} placeholder={draft.title} onChange={(event) => onChange({ ogTitle: event.target.value })} />
            </Field>
            <Field label="Descrição nas redes" hint="Vazio: usa o resumo do post.">
              <textarea rows={2} value={draft.ogDescription} maxLength={500} placeholder={draft.customExcerpt} onChange={(event) => onChange({ ogDescription: event.target.value })} />
            </Field>
            <ImageField label="Imagem nas redes (vazio: usa a capa)" value={draft.ogImage} onChange={(ogImage) => onChange({ ogImage })} onUpload={onUpload} />
          </details>
          <details className="blog-more">
            <summary>Mudar o que aparece no X (Twitter)</summary>
            <Field label="Título no X" hint="Vazio: igual ao das outras redes.">
              <input value={draft.twitterTitle} maxLength={300} onChange={(event) => onChange({ twitterTitle: event.target.value })} />
            </Field>
            <Field label="Descrição no X" hint="Vazio: igual à das outras redes.">
              <textarea rows={2} value={draft.twitterDescription} maxLength={500} onChange={(event) => onChange({ twitterDescription: event.target.value })} />
            </Field>
            <ImageField label="Imagem no X" value={draft.twitterImage} onChange={(twitterImage) => onChange({ twitterImage })} onUpload={onUpload} />
          </details>
        </section>
      )}

      <section className="blog-settings__block">
        <details className="blog-more">
          <summary>Avançado</summary>
          <Field label="Quem pode ver" hint={draft.visibility === 'public' ? undefined : 'O site da RedeCoop não tem área de membros: assim o texto não aparece completo nem vai para o Google.'}>
            <select value={draft.visibility} onChange={(event) => onChange({ visibility: event.target.value as BlogVisibility })}>
              {(Object.keys(VISIBILITY_LABEL) as BlogVisibility[]).map((value) => <option key={value} value={value}>{VISIBILITY_LABEL[value]}</option>)}
            </select>
          </Field>
          {isPost && (
            <Field label="Texto publicado antes em outro site" hint="Cole o endereço do original (URL canônica). O Google passa a mostrar o de lá, não o seu. Na dúvida, deixe vazio.">
              <input aria-label="URL canônica" value={draft.canonicalUrl} placeholder="https://" onChange={(event) => onChange({ canonicalUrl: event.target.value })} />
            </Field>
          )}
        </details>
        {draft.id && (
          <div className="blog-settings__actions">
            <button type="button" className="blog-btn" onClick={onDuplicate}><Copy size={16} aria-hidden="true" /> Duplicar</button>
            <button type="button" className="blog-btn blog-btn--danger" onClick={onDelete}><Trash2 size={16} aria-hidden="true" /> Excluir</button>
          </div>
        )}
      </section>
    </aside>
  )
}
