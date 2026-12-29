import { useEffect, useRef, useState, type ReactNode } from 'react'
import { mergeAttributes, Node, type Editor } from '@tiptap/core'
import type { DOMOutputSpec } from '@tiptap/pm/model'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { Blocks, Loader2, Play, Trash2 } from 'lucide-react'
import { ALT_MAX } from '../draft'
import { describeCard, escapeHtml, plainText, videoEmbedUrl, youtubeThumb } from './ghostHtml'

export const CALLOUT_COLORS = [
  ['green', 'Verde'],
  ['yellow', 'Amarelo'],
  ['blue', 'Azul'],
  ['red', 'Vermelho'],
  ['grey', 'Cinza'],
] as const

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: { setCallout: () => ReturnType }
  }
}

function selectNode(editor: Editor, getPos: NodeViewProps['getPos']) {
  const pos = getPos()
  if (typeof pos === 'number') editor.commands.setNodeSelection(pos)
}

/**
 * Campo dentro de um bloco. Guarda o texto digitado localmente porque a volta pelo documento é
 * assíncrona: ligado direto ao atributo, o cursor pularia para o fim a cada letra.
 */
function NodeField({ label, value, placeholder, maxLength, onChange }: {
  label: string
  value: string
  placeholder: string
  maxLength?: number
  onChange: (value: string) => void
}) {
  const [text, setText] = useState(value)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(value)
  }, [value])
  return (
    <input
      className="blog-node__field"
      aria-label={label}
      value={text}
      placeholder={placeholder}
      maxLength={maxLength}
      onFocus={() => { focused.current = true }}
      onBlur={() => { focused.current = false }}
      onChange={(event) => { setText(event.target.value); onChange(event.target.value) }}
    />
  )
}

function NodeFrame({ props, className, label, children }: { props: NodeViewProps; className: string; label: string; children: ReactNode }) {
  return (
    <NodeViewWrapper className={`blog-node ${className} ${props.selected ? 'is-selected' : ''}`} data-drag-handle="">
      {children}
      <button type="button" className="blog-node__remove" aria-label={`Remover ${label}`} title={`Remover ${label}`} onClick={() => props.deleteNode()}>
        <Trash2 size={16} />
      </button>
    </NodeViewWrapper>
  )
}

/* ── Imagem ── */

/** Fotos que já subiram, pelo código do envio. "Refazer" traz de volta o bloco como estava: ainda enviando. */
export const finishedUploads = new Map<string, Record<string, unknown>>()

/** Legenda pode ter link e negrito (o Ghost permite). Só o que está nesta lista passa. */
function captionSpec(html: string): unknown[] {
  const walk = (parent: globalThis.Node): unknown[] => [...parent.childNodes].flatMap((node): unknown[] => {
    if (node.nodeType === globalThis.Node.TEXT_NODE) return node.nodeValue ? [node.nodeValue] : []
    if (!(node instanceof Element)) return []
    const inner = walk(node)
    const tag = node.tagName.toLowerCase()
    const href = node.getAttribute('href') || ''
    if (tag === 'a' && /^(https?:|mailto:|tel:|\/|#)/i.test(href)) return [['a', { href }, ...inner]]
    if (['strong', 'b', 'em', 'i', 'u'].includes(tag)) return [[tag, ...inner]]
    return tag === 'br' ? [['br']] : inner
  })
  return walk(new DOMParser().parseFromString(html, 'text/html').body)
}

function FigureView(props: NodeViewProps) {
  const { src, preview, alt, caption, uploading } = props.node.attrs as Record<string, string>
  const text = plainText(caption || '')
  useEffect(() => {
    const done = uploading && finishedUploads.get(uploading)
    if (done) queueMicrotask(() => props.updateAttributes(done))
    // Só interessa quando o bloco aparece; o envio normal atualiza sozinho.
  }, [uploading])
  return (
    <NodeFrame props={props} className="blog-figure" label="imagem">
      <img src={uploading ? preview : src} alt={alt || ''} onClick={() => selectNode(props.editor, props.getPos)} />
      {uploading && <p className="blog-node__busy" role="status"><Loader2 size={18} className="blog-spin" /> Enviando foto…</p>}
      {!uploading && !alt && !props.selected && (
        <button type="button" className="blog-node__hint" onClick={() => selectNode(props.editor, props.getPos)}>Descreva a foto para o Google</button>
      )}
      {!uploading && props.selected && (
        <div className="blog-node__fields">
          <NodeField label="Descrição da foto" value={alt || ''} maxLength={ALT_MAX} placeholder="Descreva a foto (o Google e os leitores de tela usam isto)" onChange={(value) => props.updateAttributes({ alt: value })} />
          <NodeField label="Legenda da foto" value={text} placeholder="Legenda (aparece embaixo da foto)" onChange={(value) => props.updateAttributes({ caption: escapeHtml(value) })} />
        </div>
      )}
      {!props.selected && text && <p className="blog-figure__caption">{text}</p>}
    </NodeFrame>
  )
}

function imageAttrs(image: Element | null) {
  const src = image?.getAttribute('src')
  if (!src) return false
  return { src, alt: image?.getAttribute('alt') || '', width: image?.getAttribute('width'), height: image?.getAttribute('height') }
}

export const Figure = Node.create({
  name: 'figure',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return Object.fromEntries(['src', 'alt', 'caption', 'href', 'width', 'height', 'size', 'uploading', 'preview'].map((name) => [name, { default: null }]))
  },

  parseHTML() {
    return [
      {
        tag: 'figure.kg-image-card',
        getAttrs: (element) => {
          const attrs = imageAttrs(element.querySelector('img'))
          return attrs && {
            ...attrs,
            href: element.querySelector('a > img')?.parentElement?.getAttribute('href') || null,
            caption: element.querySelector('figcaption')?.innerHTML || null,
            size: /kg-width-(wide|full)/.exec(element.className)?.[1] || null,
          }
        },
      },
      { tag: 'img[src]', getAttrs: (element) => imageAttrs(element) },
    ]
  },

  renderHTML({ node }) {
    const { src, alt, caption, href, width, height, size, uploading } = node.attrs
    // Ainda enviando: fica marcado e sai do HTML em toGhostHtml.
    if (uploading) return ['figure', { 'data-uploading': uploading }]
    const image: DOMOutputSpec = ['img', { src, alt: alt || '', class: 'kg-image', ...(width && height ? { width, height } : {}) }]
    const legend = caption ? captionSpec(caption) : []
    return [
      'figure',
      { class: ['kg-card kg-image-card', size && `kg-width-${size}`, legend.length && 'kg-card-hascaption'].filter(Boolean).join(' ') },
      href ? ['a', { href }, image] : image,
      ...(legend.length ? [['figcaption', ...legend] as unknown as DOMOutputSpec] : []),
    ] as unknown as DOMOutputSpec
  },

  addNodeView() {
    return ReactNodeViewRenderer(FigureView)
  },
})

/* ── Vídeo do YouTube ou do Vimeo ── */

function VideoView(props: NodeViewProps) {
  const src = String(props.node.attrs.src || '')
  const thumb = youtubeThumb(src)
  return (
    <NodeFrame props={props} className="blog-video" label="vídeo">
      <div className="blog-video__frame" style={thumb ? { backgroundImage: `url("${thumb}")` } : undefined} onClick={() => selectNode(props.editor, props.getPos)}>
        <span className="blog-video__play"><Play size={26} fill="currentColor" /></span>
        <span className="blog-video__name">{thumb ? 'YouTube' : 'Vimeo'}</span>
      </div>
    </NodeFrame>
  )
}

export const VideoEmbed = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return { src: { default: null }, caption: { default: null } }
  },

  parseHTML() {
    const read = (element: Element) => {
      const src = videoEmbedUrl(element.querySelector('iframe')?.getAttribute('src') || element.getAttribute('src') || '')
      return src ? { src, caption: element.querySelector('figcaption')?.innerHTML || null } : false
    }
    return [{ tag: 'figure.kg-embed-card', getAttrs: read }, { tag: 'iframe[src]', getAttrs: read }]
  },

  renderHTML({ node }) {
    const legend = node.attrs.caption ? captionSpec(node.attrs.caption) : []
    const title = youtubeThumb(node.attrs.src || '') ? 'Vídeo do YouTube' : 'Vídeo do Vimeo'
    return [
      'figure',
      { class: `kg-card kg-embed-card${legend.length ? ' kg-card-hascaption' : ''}` },
      ['iframe', { src: node.attrs.src, width: '560', height: '315', title, loading: 'lazy', frameborder: '0', allow: 'encrypted-media; picture-in-picture', allowfullscreen: 'true' }],
      ...(legend.length ? [['figcaption', ...legend] as unknown as DOMOutputSpec] : []),
    ] as unknown as DOMOutputSpec
  },

  addNodeView() {
    return ReactNodeViewRenderer(VideoView)
  },
})

/* ── Botão ── */

function ButtonView(props: NodeViewProps) {
  const { text, href } = props.node.attrs as Record<string, string>
  return (
    <NodeFrame props={props} className="blog-button-card" label="botão">
      <span className="blog-button-card__face" onClick={() => selectNode(props.editor, props.getPos)}>{text || 'Texto do botão'}</span>
      {(props.selected || !text || !href) && (
        <div className="blog-node__fields">
          <NodeField label="Texto do botão" value={text || ''} placeholder="Texto do botão. Ex.: Fale conosco" onChange={(value) => props.updateAttributes({ text: value })} />
          <NodeField label="Link do botão" value={href || ''} placeholder="Link. Ex.: https://redecooprs.com.br/contato" onChange={(value) => props.updateAttributes({ href: value.trim() })} />
        </div>
      )}
    </NodeFrame>
  )
}

export const ButtonCard = Node.create({
  name: 'buttonCard',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return { text: { default: '' }, href: { default: '' }, align: { default: 'center' } }
  },

  parseHTML() {
    return [{
      tag: 'div.kg-button-card',
      getAttrs: (element) => ({
        text: element.textContent?.trim() || '',
        href: element.querySelector('a')?.getAttribute('href') || '',
        align: element.classList.contains('kg-align-left') ? 'left' : 'center',
      }),
    }]
  },

  renderHTML({ node }) {
    const { text, href, align } = node.attrs
    const safe = /^(https?:|mailto:|tel:|\/|#)/i.test(href) ? href : `https://${href}`
    return ['div', { class: `kg-card kg-button-card kg-align-${align}` }, ['a', { href: href ? safe : '#', class: 'kg-btn kg-btn-accent' }, text || 'Saiba mais']]
  },

  addNodeView() {
    return ReactNodeViewRenderer(ButtonView)
  },
})

/* ── Cartão que só o Ghost edita ── */

function GhostCardView(props: NodeViewProps) {
  const card = describeCard(decodeURIComponent(String(props.node.attrs.raw || '')))
  return (
    <NodeFrame props={props} className="blog-ghost-card" label={card.label.toLowerCase()}>
      <div className="blog-ghost-card__body" onClick={() => selectNode(props.editor, props.getPos)}>
        {card.images.length > 0 ? card.images.map((src, index) => <img key={index} src={src} alt="" />) : <Blocks size={20} aria-hidden="true" />}
        <p>
          <strong>{card.label}</strong>
          {card.text && <span>{card.text}</span>}
          <small>Feito no Ghost. Fica igual no site; para mudar o conteúdo dele, use o Ghost Admin.</small>
        </p>
      </div>
    </NodeFrame>
  )
}

export const GhostCard = Node.create({
  name: 'ghostCard',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return { raw: { default: '' } }
  },

  parseHTML() {
    return [{
      tag: 'div[data-ghost-card]',
      getAttrs: (element) => {
        const raw = element.getAttribute('data-ghost-card') || ''
        try {
          return decodeURIComponent(raw) ? { raw } : false
        } catch {
          return false
        }
      },
    }]
  },

  renderHTML({ node }) {
    return ['div', { 'data-ghost-card': node.attrs.raw }]
  },

  addNodeView() {
    return ReactNodeViewRenderer(GhostCardView)
  },
})

/* ── Caixa de destaque ── */

function CalloutView({ node }: NodeViewProps) {
  return (
    <NodeViewWrapper className={`blog-callout blog-callout--${node.attrs.background}`}>
      {node.attrs.emoji && <span className="blog-callout__emoji" contentEditable={false}>{node.attrs.emoji}</span>}
      <NodeViewContent className="blog-callout__text" />
    </NodeViewWrapper>
  )
}

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return { emoji: { default: '💡' }, background: { default: 'green' } }
  },

  parseHTML() {
    return [{
      tag: 'div.kg-callout-card',
      contentElement: (element) => (element as HTMLElement).querySelector<HTMLElement>('.kg-callout-text') || (element as HTMLElement),
      getAttrs: (element) => ({
        emoji: element.querySelector('.kg-callout-emoji')?.textContent?.trim() || '',
        background: /kg-callout-card-([a-z]+)/.exec(element.className)?.[1] || 'grey',
      }),
    }]
  },

  renderHTML({ node }) {
    const { emoji, background } = node.attrs
    return [
      'div',
      mergeAttributes({ class: `kg-card kg-callout-card kg-callout-card-${background}` }),
      ...(emoji ? [['div', { class: 'kg-callout-emoji' }, emoji]] : []),
      ['div', { class: 'kg-callout-text' }, 0],
    ] as unknown as DOMOutputSpec
  },

  addCommands() {
    return {
      setCallout: () => ({ commands }) => commands.toggleNode(this.name, 'paragraph'),
    }
  },

  addKeyboardShortcuts() {
    return {
      // Enter sai do destaque; Shift+Enter quebra a linha dentro dele.
      Enter: ({ editor }) => {
        if (!editor.isActive(this.name)) return false
        const after = editor.state.selection.$from.after()
        return editor.chain().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1).run()
      },
      Backspace: ({ editor }) => {
        const { empty, $from } = editor.state.selection
        if (!empty || !editor.isActive(this.name) || $from.parentOffset > 0) return false
        return editor.commands.setNode('paragraph')
      },
    }
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutView)
  },
})

