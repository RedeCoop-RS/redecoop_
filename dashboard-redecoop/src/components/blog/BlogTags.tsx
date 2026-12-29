import { useState, type FormEvent } from 'react'
import toast from 'react-hot-toast'
import { List, Pencil, Tag, Trash2 } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { TableActionsMenu } from '@/components/ui/TableActionsMenu'
import { useModal } from '@/contexts/ModalContext'
import { blogErrorMessage, blogService, type BlogTag } from '@/services/blog.service'
import { plural } from './format'

interface BlogTagsProps {
  tags: BlogTag[]
  /** Tag aberta no formulário; 'nova' cria outra. */
  editing: BlogTag | 'nova' | null
  onEdit: (tag: BlogTag | 'nova' | null) => void
  onShowPosts: (tag: BlogTag) => void
  onChanged: () => Promise<void>
}

function TagForm({ tag, onClose, onChanged }: { tag: BlogTag | null; onClose: () => void; onChanged: () => Promise<void> }) {
  const [name, setName] = useState(tag?.name || '')
  const [description, setDescription] = useState(tag?.description || '')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const body = { name: name.trim(), description: description.trim() || undefined }
    try {
      if (tag) await blogService.updateTag(tag.id, { ...body, updatedAt: tag.updatedAt })
      else await blogService.createTag(body)
      await onChanged()
      toast.success(tag ? 'Tag atualizada.' : 'Tag criada.')
      onClose()
    } catch (error) {
      toast.error(blogErrorMessage(error))
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={tag ? 'Editar tag' : 'Nova tag'} size="sm">
      <form className="blog-form" onSubmit={(event) => void submit(event)}>
        <label className="blog-field">
          <span className="blog-field__label">Nome da tag</span>
          <input autoFocus required maxLength={191} value={name} placeholder="Ex.: Agricultura familiar" onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="blog-field">
          <span className="blog-field__label">Descrição (opcional)</span>
          <textarea rows={2} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <div className="blog-form__actions">
          <button type="button" className="blog-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="blog-btn blog-btn--primary" disabled={busy || !name.trim()}>{tag ? 'Salvar' : 'Criar tag'}</button>
        </div>
      </form>
    </Modal>
  )
}

export function BlogTags({ tags, editing, onEdit, onShowPosts, onChanged }: BlogTagsProps) {
  const { confirm } = useModal()

  async function remove(tag: BlogTag) {
    const go = await confirm({
      title: `Excluir a tag “${tag.name}”?`,
      message: tag.postCount ? `Ela sai de ${plural(tag.postCount, 'post', 'posts')}. Os posts continuam no ar.` : 'Nenhum post usa esta tag.',
      confirmLabel: 'Excluir',
      cancelLabel: 'Voltar',
      variant: 'danger',
    })
    if (!go) return
    try {
      await blogService.deleteTag(tag.id)
      await onChanged()
      toast.success('Tag excluída.')
    } catch (error) {
      toast.error(blogErrorMessage(error))
    }
  }

  return (
    <section className="blog-card" aria-label="Tags">
      {tags.length === 0 && (
        <div className="blog-empty">
          <Tag size={30} aria-hidden="true" />
          <p>Tags juntam os posts do mesmo assunto. Nenhuma criada ainda.</p>
          <button type="button" className="blog-btn blog-btn--primary" onClick={() => onEdit('nova')}>Criar a primeira</button>
        </div>
      )}
      {tags.map((tag) => (
        <article key={tag.id} className="blog-row blog-row--tag" aria-label={tag.name}>
          <button type="button" className="blog-row__main" onClick={() => onEdit(tag)}>
            <span className="blog-row__text">
              <strong>{tag.name}</strong>
              <small>{tag.description || tag.slug}</small>
            </span>
          </button>
          <button type="button" className="blog-link" disabled={!tag.postCount} onClick={() => onShowPosts(tag)}>{plural(tag.postCount || 0, 'post', 'posts')}</button>
          <TableActionsMenu
            row={tag}
            actions={[
              { label: 'Editar', icon: <Pencil size={15} />, onClick: () => onEdit(tag) },
              { label: 'Ver posts', icon: <List size={15} />, hidden: () => !tag.postCount, onClick: () => onShowPosts(tag) },
              { label: 'Excluir', icon: <Trash2 size={15} />, variant: 'danger', onClick: () => void remove(tag) },
            ]}
          />
        </article>
      ))}
      {editing && <TagForm tag={editing === 'nova' ? null : editing} onClose={() => onEdit(null)} onChanged={onChanged} />}
    </section>
  )
}
