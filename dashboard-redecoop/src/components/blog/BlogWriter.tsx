import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'
import { Check, ChevronLeft, CircleAlert, ExternalLink, Eye, ImagePlus, Loader2, PanelRight } from 'lucide-react'
import { useModal } from '@/contexts/ModalContext'
import { blogErrorMessage, blogService, STATUS_LABEL, type BlogAuthor, type BlogTag } from '@/services/blog.service'
import { BlogEditor } from './BlogEditor'
import { BlogPostSettings } from './BlogPostSettings'
import { BlogPreview } from './BlogPreview'
import { BlogPublish } from './BlogPublish'
import { ALT_MAX, EXCERPT_MAX, isBlank, isDirty, TITLE_MAX, type BlogDraft } from './draft'
import { IMAGE_ACCEPT, imageFiles, shrinkImage } from './editor/imageFile'
import { dateTime, plural, timeAgo } from './format'
import { postSiteUrl } from './siteLinks'
import type { BlogDraftControl } from './useBlogDraft'

const SETTINGS_KEY = 'redecoop:blog:configuracoes'

/** Campo que cresce com o texto, em vez de esconder o que passou da linha. */
function GrowingText({ value, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const fit = () => {
      element.style.height = '0'
      element.style.height = `${element.scrollHeight}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [value])
  return <textarea ref={ref} rows={1} value={value} {...props} />
}

function Cover({ draft, onChange, onUpload }: { draft: BlogDraft; onChange: BlogDraftControl['change']; onUpload: (file: File) => Promise<string> }) {
  const [preview, setPreview] = useState('')
  const [over, setOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function send(file?: File) {
    if (!file) return
    const local = URL.createObjectURL(file)
    const { featureImageAlt, featureImageCaption } = draft
    setPreview(local)
    // Foto nova, descrição e legenda novas. Já aqui, para não apagar o que for escrito enquanto ela sobe.
    if (featureImageAlt || featureImageCaption) onChange({ featureImageAlt: '', featureImageCaption: '' })
    await onUpload(file).then((featureImage) => onChange({ featureImage }), () => onChange({ featureImageAlt, featureImageCaption }))
    setPreview('')
    URL.revokeObjectURL(local)
  }

  const image = preview || draft.featureImage
  return (
    <div
      className={`blog-cover ${over ? 'is-over' : ''}`}
      onDragOver={(event) => { event.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => { event.preventDefault(); setOver(false); void send(imageFiles(event.dataTransfer.files)[0]) }}
    >
      {image ? (
        <>
          <div className="blog-cover__image">
            <img src={image} alt={draft.featureImageAlt} />
            {preview ? (
              <p className="blog-node__busy" role="status"><Loader2 size={18} className="blog-spin" /> Enviando foto…</p>
            ) : (
              <div className="blog-cover__actions">
                <button type="button" className="blog-btn" onClick={() => inputRef.current?.click()}>Trocar</button>
                <button type="button" className="blog-btn" onClick={() => onChange({ featureImage: '', featureImageAlt: '', featureImageCaption: '' })}>Remover</button>
              </div>
            )}
          </div>
          <div className="blog-cover__fields">
            <input aria-label="Descrição da capa" value={draft.featureImageAlt} maxLength={ALT_MAX} placeholder="Descreva a foto (o Google e os leitores de tela usam isto)" onChange={(event) => onChange({ featureImageAlt: event.target.value })} />
            <input aria-label="Legenda da capa" value={draft.featureImageCaption} maxLength={300} placeholder="Legenda (opcional)" onChange={(event) => onChange({ featureImageCaption: event.target.value })} />
          </div>
        </>
      ) : (
        <button type="button" className="blog-cover__add" onClick={() => inputRef.current?.click()}>
          <ImagePlus size={20} aria-hidden="true" /> Adicionar imagem de capa
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={IMAGE_ACCEPT}
        aria-label="Imagem de capa"
        onChange={(event) => {
          const [file] = imageFiles(event.target.files)
          event.target.value = ''
          void send(file)
        }}
      />
    </div>
  )
}

function SaveState({ control, draft }: { control: BlogDraftControl; draft: BlogDraft }) {
  const dirty = isDirty(draft) && !isBlank(draft)
  if (draft.conflict) return <span className="blog-save-state is-bad"><CircleAlert size={15} aria-hidden="true" /> Alterado em outro lugar</span>
  if (control.saveState === 'error') return <span className="blog-save-state is-bad" title={control.saveError}><CircleAlert size={15} aria-hidden="true" /> Não salvou</span>
  if (control.saveState === 'saving') return <span className="blog-save-state"><Loader2 size={15} className="blog-spin" aria-hidden="true" /> Salvando…</span>
  if (dirty) return <span className="blog-save-state">{draft.status === 'draft' ? 'Escrevendo…' : 'Mudanças ainda fora do site'}</span>
  if (control.saveState === 'saved' && draft.status === 'draft') return <span className="blog-save-state" title="O rascunho é salvo sozinho enquanto você escreve"><Check size={15} aria-hidden="true" /> Salvo</span>
  if (draft.status === 'scheduled') return <span className="blog-save-state">para {dateTime(draft.publishedAt)}</span>
  return <span className="blog-save-state">{draft.id ? '' : 'Salva sozinho enquanto você escreve'}</span>
}

interface BlogWriterProps {
  control: BlogDraftControl
  draft: BlogDraft
  tags: BlogTag[]
  authors: BlogAuthor[]
  onTagCreated: (tag: BlogTag) => void
  onBack: () => void
  /** Sai sem perguntar: o post foi excluído ou virou outro. */
  onGone: (openId?: string) => void
}

export function BlogWriter({ control, draft, tags, authors, onTagCreated, onBack, onGone }: BlogWriterProps) {
  const { confirm } = useModal()
  const [settings, setSettings] = useState(() => window.innerWidth >= 1180 && localStorage.getItem(SETTINGS_KEY) !== '0')
  const [preview, setPreview] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [words, setWords] = useState(0)
  const [uploads, setUploads] = useState(0)
  const focusText = useRef<(() => void) | null>(null)
  const isPost = draft.resource === 'post'
  const dirty = isDirty(draft)
  const minutes = words ? Math.max(1, Math.round(words / 200)) : 0

  useEffect(() => {
    const panel = document.querySelector('.dashboard-shell')
    document.body.classList.add('blog-writing')
    // A tela de trás sai do alcance do Tab e do leitor de tela.
    panel?.setAttribute('inert', '')
    return () => {
      document.body.classList.remove('blog-writing')
      panel?.removeAttribute('inert')
    }
  }, [])

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return
      event.preventDefault()
      // No ar, Ctrl+S não atualiza o site sem querer: para isso existe o botão.
      if (draft.status === 'draft') void control.save()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [control, draft.status])

  function toggleSettings(open: boolean) {
    setSettings(open)
    if (window.innerWidth >= 1180) localStorage.setItem(SETTINGS_KEY, open ? '1' : '0')
  }

  async function upload(file: File): Promise<string> {
    setUploads((count) => count + 1)
    try {
      return (await blogService.upload(await shrinkImage(file))).url
    } catch (error) {
      toast.error(`A foto não subiu. ${blogErrorMessage(error)}`)
      throw error
    } finally {
      setUploads((count) => count - 1)
    }
  }

  function startPublish() {
    if (!draft.title.trim()) {
      toast.error('Escreva o título antes de publicar.')
      document.getElementById('blog-title')?.focus()
      return
    }
    setPublishing(true)
  }

  async function update() {
    if (!draft.title.trim()) {
      toast.error('O post precisa de um título.')
      return
    }
    setUpdating(true)
    const saved = await control.save()
    setUpdating(false)
    if (saved) toast.success(saved.status === 'scheduled' ? 'Agendamento atualizado.' : 'Atualizado. Em menos de 1 minuto está no site.')
  }

  async function duplicate() {
    if (!draft.id || (draft.status === 'draft' && !await control.save())) return
    try {
      const copy = await blogService.duplicate(draft.id, draft.resource)
      toast.success('Cópia criada como rascunho. Você está nela agora.')
      onGone(copy.id)
    } catch (error) {
      toast.error(blogErrorMessage(error))
    }
  }

  async function remove() {
    const go = await confirm({
      title: 'Excluir de vez?',
      message: draft.status === 'published' ? 'O post sai do site e é apagado do Ghost. Não dá para desfazer.' : 'Não dá para desfazer.',
      confirmLabel: 'Excluir',
      cancelLabel: 'Voltar',
      variant: 'danger',
    })
    if (!go) return
    try {
      await control.remove()
      toast.success('Excluído.')
      onGone()
    } catch (error) {
      toast.error(blogErrorMessage(error))
    }
  }

  function titleKeys(event: KeyboardEvent) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    focusText.current?.()
  }

  return createPortal(
    <div className="blog-writer" role="dialog" aria-modal="true" aria-label={isPost ? 'Editor de post' : 'Editor de página'}>
      <header className="blog-writer__bar">
        <button type="button" className="blog-back" onClick={onBack}><ChevronLeft size={20} aria-hidden="true" /> {isPost ? 'Posts' : 'Páginas'}</button>
        <span className="blog-writer__state">
          <span className={`blog-status blog-status--${draft.status}`}>{STATUS_LABEL[draft.status]}</span>
          <SaveState control={control} draft={draft} />
        </span>
        <div className="blog-writer__actions">
          {isPost && draft.status === 'published' && (
            <a className="blog-btn blog-btn--quiet" href={postSiteUrl(draft.slug)} target="_blank" rel="noopener noreferrer" aria-label="Ver no site">
              <ExternalLink size={17} aria-hidden="true" /> <span>Ver no site</span>
            </a>
          )}
          {isPost && (
            <button type="button" className="blog-btn blog-btn--quiet" aria-label="Pré-visualizar" onClick={() => setPreview(true)}>
              <Eye size={17} aria-hidden="true" /> <span>Pré-visualizar</span>
            </button>
          )}
          {draft.status === 'draft' ? (
            <button type="button" className="blog-btn blog-btn--primary" disabled={uploads > 0 || draft.conflict} onClick={startPublish}>
              {uploads > 0 ? 'Enviando foto…' : 'Publicar'}
            </button>
          ) : (
            <>
              <button type="button" className="blog-btn blog-btn--quiet blog-writer__down" onClick={() => void control.unpublish()}>
                {draft.status === 'scheduled' ? 'Cancelar agendamento' : 'Despublicar'}
              </button>
              <button type="button" className="blog-btn blog-btn--primary" disabled={!dirty || updating || uploads > 0 || draft.conflict} onClick={() => void update()}>
                {uploads > 0 ? 'Enviando foto…' : updating ? 'Atualizando…' : 'Atualizar'}
              </button>
            </>
          )}
          <button type="button" className="blog-tool" aria-label="Configurações" title="Configurações" aria-pressed={settings} onClick={() => toggleSettings(!settings)}><PanelRight size={19} /></button>
        </div>
      </header>

      <div className={`blog-writer__body ${settings ? 'has-settings' : ''}`}>
        <main className="blog-canvas">
          {draft.conflict && (
            <div className="blog-banner blog-banner--bad" role="alert">
              <p>Este conteúdo foi alterado em outro lugar depois que você abriu. Para não apagar o que a outra pessoa fez, carregue a versão mais nova.</p>
              <button type="button" className="blog-btn" onClick={() => void control.reload()}>Carregar versão mais nova</button>
            </div>
          )}
          {!draft.conflict && control.saveState === 'error' && (
            <div className="blog-banner blog-banner--bad" role="alert">
              <p>Não deu para salvar: {control.saveError} {draft.status === 'draft' && 'Continue escrevendo: o painel tenta de novo sozinho.'}</p>
            </div>
          )}
          {control.backup && (
            <div className="blog-banner" role="alert">
              <p>Tem um texto {draft.id ? 'deste post' : 'novo'} que não chegou a ser salvo ({timeAgo(new Date(control.backup.at).toISOString())}).</p>
              <button type="button" className="blog-btn blog-btn--primary" onClick={control.restore}>Recuperar</button>
              <button type="button" className="blog-btn" onClick={control.discard}>Descartar</button>
            </div>
          )}
          <Cover draft={draft} onChange={control.change} onUpload={upload} />
          <GrowingText
            id="blog-title"
            className="blog-title"
            aria-label="Título"
            placeholder="Título do post"
            autoFocus={!draft.id}
            maxLength={TITLE_MAX}
            value={draft.title}
            onKeyDown={titleKeys}
            onChange={(event) => control.change({ title: event.target.value.replace(/\n/g, ' ') })}
          />
          <GrowingText
            className="blog-excerpt"
            aria-label="Resumo"
            placeholder="Resumo: 1 ou 2 frases que aparecem na lista do blog e no Google"
            maxLength={EXCERPT_MAX}
            value={draft.customExcerpt}
            onKeyDown={titleKeys}
            onChange={(event) => control.change({ customExcerpt: event.target.value.replace(/\n/g, ' ') })}
          />
          <BlogEditor
            key={draft.key}
            html={draft.html}
            onChange={(html) => control.change({ html })}
            onWords={setWords}
            onUpload={upload}
            focusRef={focusText}
          />
          {words > 0 && <p className="blog-count">{plural(words, 'palavra', 'palavras')} · {minutes} min de leitura</p>}
        </main>
        {settings && (
          <BlogPostSettings
            draft={draft}
            tags={tags}
            authors={authors}
            onChange={control.change}
            onUpload={upload}
            onTagCreated={onTagCreated}
            onDuplicate={() => void duplicate()}
            onDelete={() => void remove()}
            onClose={() => toggleSettings(false)}
          />
        )}
      </div>

      {preview && <BlogPreview draft={draft} tags={tags} authors={authors} minutes={minutes} onClose={() => setPreview(false)} />}
      {publishing && <BlogPublish draft={draft} onPublish={control.publish} onClose={() => setPublishing(false)} />}
    </div>,
    document.body,
  )
}
