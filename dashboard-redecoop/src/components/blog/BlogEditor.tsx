import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import toast from 'react-hot-toast'
import { EditorContent, useEditor } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import CharacterCount from '@tiptap/extension-character-count'
import Link from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import Table from '@tiptap/extension-table'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import TableRow from '@tiptap/extension-table-row'
import Underline from '@tiptap/extension-underline'
import StarterKit from '@tiptap/starter-kit'
import { Bold, Italic, Link2, List, ListOrdered, Plus, Quote, Redo2, Strikethrough, Underline as UnderlineIcon, Undo2 } from 'lucide-react'
import { cleanPastedHtml, plainText, toEditorHtml, toGhostHtml, videoEmbedUrl } from './editor/ghostHtml'
import { IMAGE_ACCEPT, imageFiles, imageSize } from './editor/imageFile'
import { InsertMenu, matchItems, runInsert, type InsertKey } from './editor/InsertMenu'
import { insertBlock, writeBelow } from './editor/insert'
import { ButtonCard, Callout, CALLOUT_COLORS, Figure, finishedUploads, GhostCard, VideoEmbed } from './editor/nodes'

/** Um editor por post: ao trocar de post, monte outro (com `key`), para o Desfazer não misturar os dois. */
interface BlogEditorProps {
  html: string
  onChange: (html: string) => void
  onWords: (words: number) => void
  onUpload: (file: File) => Promise<string>
  /** Leva o cursor para o começo do texto (Enter no título). */
  focusRef: RefObject<(() => void) | null>
}

type Context = 'table' | 'callout' | 'link'

/** Onde desenhar o que flutua sobre o texto, em pixels dentro do editor. */
interface Spots {
  plus: number | null
  slash: { top: number; left: number; query: string } | null
  context: { kind: Context; top: number; left: number } | null
}

const NOWHERE: Spots = { plus: null, slash: null, context: null }
const EMOJI = ['💡', '⚠️', '✅', '📌', '💚', '📣']
const BLOCK_STYLES = [
  ['p', 'Texto normal'],
  ['2', 'Título'],
  ['3', 'Subtítulo'],
  ['4', 'Título pequeno'],
]

const EXTENSIONS = [
  StarterKit.configure({ heading: { levels: [2, 3, 4] }, dropcursor: { color: '#009640', width: 3 } }),
  Underline,
  // Sem rel="nofollow": link para o próprio site precisa contar para o Google.
  Link.configure({ openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { target: null, rel: null } }),
  Placeholder.configure({ placeholder: 'Comece a escrever… ou digite / para inserir foto, vídeo e mais' }),
  Table.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
  CharacterCount,
  Figure,
  VideoEmbed,
  ButtonCard,
  GhostCard,
  Callout,
]

/** `/fot` numa linha vazia → "fot". */
function slashQuery(editor: Editor): string | null {
  const { empty, $from } = editor.state.selection
  if (!empty || $from.depth !== 1 || $from.parent.type.name !== 'paragraph') return null
  const text = $from.parent.textContent
  return $from.parentOffset === text.length ? /^\/([\p{L}\d ]{0,20})$/u.exec(text)?.[1] ?? null : null
}

function locate(editor: Editor, wrap: HTMLElement): Spots {
  const base = wrap.getBoundingClientRect()
  const { $from, empty } = editor.state.selection
  const caret = editor.view.coordsAtPos($from.pos)
  const query = slashQuery(editor)
  const emptyLine = empty && $from.depth === 1 && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0
  let context: Spots['context'] = null
  const kind = (['callout', 'table'] as const).find((name) => editor.isActive(name))
  if (kind) {
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      if ($from.node(depth).type.name !== kind) continue
      const box = (editor.view.nodeDOM($from.before(depth)) as HTMLElement | null)?.getBoundingClientRect()
      if (box) context = { kind, top: box.top - base.top, left: box.left - base.left }
    }
  } else if (editor.isActive('link')) {
    context = { kind: 'link', top: caret.bottom - base.top, left: Math.max(0, Math.min(caret.left - base.left - 40, base.width - 340)) }
  }
  return {
    plus: emptyLine ? caret.top - base.top + (caret.bottom - caret.top) / 2 : null,
    slash: query === null ? null : { top: caret.bottom - base.top + 6, left: caret.left - base.left, query },
    context,
  }
}

/** Aceita "redecooprs.com.br", e-mail e telefone, não só endereço completo. */
function normalizeLink(value: string): string | null {
  const text = value.trim()
  if (!text || /\s/.test(text)) return null
  if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(text)) return text
  if (/^[^@/]+@[^@/]+\.[a-z]{2,}$/i.test(text)) return `mailto:${text}`
  return /^[\w-]+(\.[\w-]+)+([/?#].*)?$/i.test(text) ? `https://${text}` : null
}

function Tool({ label, keys, pressed, disabled, onClick, children }: {
  label: string
  keys?: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className="blog-tool"
      aria-label={label}
      title={keys ? `${label} (${keys})` : label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function AskForm({ label, placeholder, initial, action, error, onSubmit, onCancel }: {
  label: string
  placeholder: string
  initial: string
  action: string
  error: string
  onSubmit: (value: string) => boolean
  onCancel: () => void
}) {
  const [value, setValue] = useState(initial)
  const [failed, setFailed] = useState(false)
  function submit(event: FormEvent) {
    event.preventDefault()
    setFailed(!onSubmit(value))
  }
  return (
    <form className="blog-ask" onSubmit={submit} onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}>
      <label>
        <span>{label}</span>
        <input autoFocus value={value} placeholder={placeholder} onChange={(event) => { setValue(event.target.value); setFailed(false) }} />
      </label>
      {failed && <p role="alert">{error}</p>}
      <div>
        <button type="button" className="blog-btn" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="blog-btn blog-btn--primary">{action}</button>
      </div>
    </form>
  )
}

export function BlogEditor(props: BlogEditorProps) {
  const latest = useRef(props)
  latest.current = props
  const wrapRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  /** Último HTML que o rascunho conhece. Só avisa mudança quando difere dele. */
  const known = useRef('')
  const [initial] = useState(() => toEditorHtml(props.html))
  const [spots, setSpots] = useState<Spots>(NOWHERE)
  const [focused, setFocused] = useState(false)
  const [asking, setAsking] = useState<'link' | 'video' | null>(null)
  const [menu, setMenu] = useState<'bar' | 'plus' | null>(null)
  const [active, setActive] = useState(0)
  const [dismissed, setDismissed] = useState(false)

  const slash = focused && !dismissed ? spots.slash : null
  const items = matchItems(slash?.query ?? '')
  const keys = useRef<(event: KeyboardEvent) => boolean>(() => false)

  const editor = useEditor({
    immediatelyRender: true,
    extensions: EXTENSIONS,
    content: initial,
    editorProps: {
      attributes: { class: 'blog-prose', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Conteúdo' },
      handleKeyDown: (_view, event) => keys.current(event),
      handleTextInput: (view, _from, _to, text) => writeBelow(view, text),
      handleDOMEvents: {
        // Teclado de celular e acento não passam pelo handleTextInput.
        compositionstart: (view) => {
          writeBelow(view)
          return false
        },
      },
      transformPastedHTML: (html) => {
        const clean = cleanPastedHtml(html)
        if (clean.lostImages) toast('As fotos não vêm junto ao colar do Word. Arraste os arquivos delas para o texto.', { icon: '🖼️', duration: 7000 })
        return clean.html
      },
      handlePaste: (view, event) => {
        writeBelow(view)
        const files = imageFiles(event.clipboardData?.files)
        const html = event.clipboardData?.getData('text/html') || ''
        // Word e Excel mandam também uma foto do trecho copiado: com texto no HTML, vale o texto.
        if (files.length && !plainText(html)) {
          event.preventDefault()
          void insertImages(files)
          return true
        }
        const video = videoEmbedUrl(event.clipboardData?.getData('text/plain') || '')
        if (!video || editor.state.selection.$from.parent.content.size > 0) return false
        event.preventDefault()
        insertBlock(editor, { type: 'video', attrs: { src: video } })
        return true
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = moved ? [] : imageFiles(event.dataTransfer?.files)
        if (!files.length) return false
        event.preventDefault()
        const spot = view.posAtCoords({ left: event.clientX, top: event.clientY })
        if (spot) editor.commands.setTextSelection(spot.pos)
        void insertImages(files)
        return true
      },
    },
    onCreate: ({ editor: current }) => {
      known.current = toGhostHtml(current.getHTML())
      latest.current.onWords(current.storage.characterCount.words())
    },
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    onUpdate: ({ editor: current }) => {
      latest.current.onWords(current.storage.characterCount.words())
      const html = toGhostHtml(current.getHTML())
      if (html === known.current) return
      known.current = html
      latest.current.onChange(html)
    },
  })

  const place = useCallback(() => {
    if (editor.isDestroyed || !wrapRef.current) return
    const next = locate(editor, wrapRef.current)
    setSpots((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
  }, [editor])

  useEffect(() => {
    // No próximo quadro: os blocos em React ainda estão sendo desenhados quando a transação termina.
    const later = () => requestAnimationFrame(place)
    editor.on('transaction', later)
    editor.on('focus', later)
    window.addEventListener('resize', later)
    return () => {
      editor.off('transaction', later)
      editor.off('focus', later)
      window.removeEventListener('resize', later)
    }
  }, [editor, place])

  const query = spots.slash?.query ?? null
  useEffect(() => {
    setActive(0)
    if (query === null) setDismissed(false)
  }, [query])

  useEffect(() => {
    props.focusRef.current = () => editor.commands.focus('start')
  }, [editor, props.focusRef])

  useEffect(() => {
    if (!menu) return
    const close = (event: MouseEvent) => {
      if (!(event.target as Element).closest('.blog-insert, .blog-plus, .blog-tools__insert')) setMenu(null)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [menu])

  function pick(key: InsertKey) {
    setMenu(null)
    if (slash) {
      const { $from } = editor.state.selection
      editor.chain().focus().deleteRange({ from: $from.start(), to: $from.end() }).run()
    }
    if (key === 'image') fileRef.current?.click()
    else if (key === 'video') setAsking('video')
    else runInsert(editor, key)
  }

  keys.current = (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      setAsking('link')
      return true
    }
    if (event.key === 'Escape' && menu) {
      setMenu(null)
      return true
    }
    if (!slash && menu !== 'plus') return false
    if (event.key === 'Escape') setDismissed(true)
    else if (event.key === 'ArrowDown') setActive((index) => (index + 1) % Math.max(1, items.length))
    else if (event.key === 'ArrowUp') setActive((index) => (index - 1 + items.length) % Math.max(1, items.length))
    else if (event.key === 'Enter' && items[active]) pick(items[active].key)
    else {
      if (menu) setMenu(null)
      return false
    }
    event.preventDefault()
    return true
  }

  function patchUpload(id: string, attrs: Record<string, unknown> | null) {
    if (editor.isDestroyed) return
    const { tr } = editor.state
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'figure' || node.attrs.uploading !== id) return true
      if (attrs) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs })
      else tr.delete(pos, pos + node.nodeSize)
      return false
    })
    if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false))
  }

  async function insertImages(files: File[]) {
    await Promise.all(files.map(async (file) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
      const preview = URL.createObjectURL(file)
      insertBlock(editor, { type: 'figure', attrs: { uploading: id, preview } }, files.length === 1)
      try {
        const [src, size] = await Promise.all([latest.current.onUpload(file), imageSize(preview)])
        const attrs = { src, ...size, uploading: null, preview: null }
        finishedUploads.set(id, attrs)
        patchUpload(id, attrs)
      } catch {
        // onUpload já mostrou o motivo.
        patchUpload(id, null)
      } finally {
        URL.revokeObjectURL(preview)
      }
    }))
  }

  function applyLink(value: string): boolean {
    if (!value.trim()) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      setAsking(null)
      return true
    }
    const href = normalizeLink(value)
    if (!href) return false
    const { empty } = editor.state.selection
    if (empty && !editor.isActive('link')) editor.chain().focus().insertContent({ type: 'text', text: value.trim(), marks: [{ type: 'link', attrs: { href } }] }).run()
    else editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
    setAsking(null)
    return true
  }

  function applyVideo(value: string): boolean {
    const src = videoEmbedUrl(value)
    if (!src) return false
    insertBlock(editor, { type: 'video', attrs: { src } })
    setAsking(null)
    return true
  }

  const run = (command: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => () => {
    command(editor.chain().focus()).run()
  }
  const href = String(editor.getAttributes('link').href || '')
  const callout = editor.getAttributes('callout')
  const level = [2, 3, 4].find((value) => editor.isActive('heading', { level: value }))
  const context = focused && !asking ? spots.context : null

  return (
    <div className="blog-editor">
      <div className="blog-tools-dock">
        <div className="blog-tools" role="toolbar" aria-label="Formatação">
          <button type="button" className="blog-tools__insert" aria-expanded={menu === 'bar'} onMouseDown={(event) => event.preventDefault()} onClick={() => { setActive(-1); setMenu(menu === 'bar' ? null : 'bar') }}>
            <Plus size={18} aria-hidden="true" /> Inserir
          </button>
          <span className="blog-tools__sep" />
          <select
            aria-label="Estilo do texto"
            value={level ? String(level) : 'p'}
            onChange={(event) => {
              const next = Number(event.target.value)
              if (next) editor.chain().focus().setHeading({ level: next as 2 | 3 | 4 }).run()
              else editor.chain().focus().setParagraph().run()
            }}
          >
            {BLOCK_STYLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <span className="blog-tools__sep" />
          <Tool label="Negrito" keys="Ctrl+B" pressed={editor.isActive('bold')} onClick={run((chain) => chain.toggleBold())}><Bold size={18} /></Tool>
          <Tool label="Itálico" keys="Ctrl+I" pressed={editor.isActive('italic')} onClick={run((chain) => chain.toggleItalic())}><Italic size={18} /></Tool>
          <Tool label="Sublinhado" keys="Ctrl+U" pressed={editor.isActive('underline')} onClick={run((chain) => chain.toggleUnderline())}><UnderlineIcon size={18} /></Tool>
          <Tool label="Riscado" pressed={editor.isActive('strike')} onClick={run((chain) => chain.toggleStrike())}><Strikethrough size={18} /></Tool>
          <Tool label="Link" keys="Ctrl+K" pressed={editor.isActive('link')} onClick={() => setAsking('link')}><Link2 size={18} /></Tool>
          <span className="blog-tools__sep" />
          <Tool label="Lista" pressed={editor.isActive('bulletList')} onClick={run((chain) => chain.toggleBulletList())}><List size={18} /></Tool>
          <Tool label="Lista numerada" pressed={editor.isActive('orderedList')} onClick={run((chain) => chain.toggleOrderedList())}><ListOrdered size={18} /></Tool>
          <Tool label="Citação" pressed={editor.isActive('blockquote')} onClick={run((chain) => chain.toggleBlockquote())}><Quote size={18} /></Tool>
          <span className="blog-tools__sep" />
          <Tool label="Desfazer" keys="Ctrl+Z" disabled={!editor.can().undo()} onClick={run((chain) => chain.undo())}><Undo2 size={18} /></Tool>
          <Tool label="Refazer" keys="Ctrl+Shift+Z" disabled={!editor.can().redo()} onClick={run((chain) => chain.redo())}><Redo2 size={18} /></Tool>
        </div>
        {menu === 'bar' && <InsertMenu items={matchItems('')} active={active} onPick={pick} onHover={setActive} />}
        {asking === 'link' && (
          <AskForm
            label="Endereço do link"
            placeholder="https://… , e-mail ou telefone"
            initial={href}
            action="Aplicar link"
            error="Esse endereço não parece um link. Exemplo: https://redecooprs.com.br"
            onSubmit={applyLink}
            onCancel={() => { setAsking(null); editor.commands.focus() }}
          />
        )}
        {asking === 'video' && (
          <AskForm
            label="Link do vídeo"
            placeholder="https://www.youtube.com/watch?v=…"
            initial=""
            action="Inserir vídeo"
            error="Cole o link de um vídeo do YouTube ou do Vimeo."
            onSubmit={applyVideo}
            onCancel={() => { setAsking(null); editor.commands.focus() }}
          />
        )}
      </div>

      <div className="blog-editor__wrap" ref={wrapRef}>
        <EditorContent editor={editor} />
        {spots.plus !== null && (focused || menu === 'plus') && (
          <button
            type="button"
            className="blog-plus"
            aria-label="Inserir foto, vídeo e mais"
            title="Inserir foto, vídeo e mais"
            style={{ top: spots.plus }}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => { setActive(0); setMenu(menu === 'plus' ? null : 'plus') }}
          >
            <Plus size={18} />
          </button>
        )}
        {menu === 'plus' && spots.plus !== null && (
          <InsertMenu items={items} active={active} style={{ top: spots.plus + 22, left: 0 }} onPick={pick} onHover={setActive} />
        )}
        {slash && !menu && (
          <InsertMenu items={items} active={active} style={{ top: slash.top, left: slash.left }} onPick={pick} onHover={setActive} />
        )}
        {context && (
          <div
            className={`blog-context blog-context--${context.kind}`}
            role="toolbar"
            aria-label={{ table: 'Tabela', callout: 'Caixa de destaque', link: 'Link' }[context.kind]}
            style={{ top: context.top, left: context.left }}
            onMouseDown={(event) => event.preventDefault()}
          >
            {context.kind === 'table' && (
              <>
                <button type="button" onClick={run((chain) => chain.addRowAfter())}>+ Linha</button>
                <button type="button" onClick={run((chain) => chain.addColumnAfter())}>+ Coluna</button>
                <button type="button" onClick={run((chain) => chain.deleteRow())}>Tirar linha</button>
                <button type="button" onClick={run((chain) => chain.deleteColumn())}>Tirar coluna</button>
                <button type="button" className="is-danger" onClick={run((chain) => chain.deleteTable())}>Excluir tabela</button>
              </>
            )}
            {context.kind === 'callout' && (
              <>
                {CALLOUT_COLORS.map(([value, label]) => (
                  <button key={value} type="button" className={`blog-swatch blog-callout--${value}`} aria-label={`Fundo ${label.toLowerCase()}`} title={label} aria-pressed={callout.background === value} onClick={run((chain) => chain.updateAttributes('callout', { background: value }))} />
                ))}
                <span className="blog-tools__sep" />
                {EMOJI.map((emoji) => (
                  <button key={emoji} type="button" aria-label={`Ícone ${emoji}`} aria-pressed={callout.emoji === emoji} onClick={run((chain) => chain.updateAttributes('callout', { emoji: callout.emoji === emoji ? '' : emoji }))}>{emoji}</button>
                ))}
              </>
            )}
            {context.kind === 'link' && (
              <>
                <a href={href} target="_blank" rel="noopener noreferrer">{href}</a>
                <button type="button" onClick={() => setAsking('link')}>Editar</button>
                <button type="button" onClick={run((chain) => chain.extendMarkRange('link').unsetLink())}>Tirar link</button>
              </>
            )}
          </div>
        )}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        aria-label="Enviar imagem do conteúdo"
        onChange={(event) => {
          const files = imageFiles(event.target.files)
          event.target.value = ''
          if (files.length) void insertImages(files)
        }}
      />
    </div>
  )
}
