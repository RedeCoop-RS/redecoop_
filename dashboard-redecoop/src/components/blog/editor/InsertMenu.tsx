import { useEffect, useRef } from 'react'
import type { Editor } from '@tiptap/core'
import {
  Code,
  Heading2,
  Heading3,
  Image as ImageIcon,
  List,
  ListOrdered,
  Megaphone,
  Minus,
  MousePointerClick,
  Quote,
  Table as TableIcon,
  Video,
  type LucideIcon,
} from 'lucide-react'
import { insertBlock } from './insert'

export type InsertKey = 'image' | 'video' | 'button' | 'callout' | 'table' | 'divider' | 'h2' | 'h3' | 'list' | 'numbers' | 'quote' | 'code'

interface InsertItem {
  key: InsertKey
  label: string
  hint: string
  words: string
  icon: LucideIcon
}

const ITEMS: InsertItem[] = [
  { key: 'image', label: 'Imagem', hint: 'Foto do computador ou do celular', words: 'imagem foto figura', icon: ImageIcon },
  { key: 'video', label: 'Vídeo', hint: 'Link do YouTube ou do Vimeo', words: 'video youtube vimeo', icon: Video },
  { key: 'button', label: 'Botão', hint: 'Leva para uma página, um WhatsApp…', words: 'botao link chamada', icon: MousePointerClick },
  { key: 'callout', label: 'Caixa de destaque', hint: 'Aviso ou dica com fundo colorido', words: 'caixa destaque aviso dica', icon: Megaphone },
  { key: 'table', label: 'Tabela', hint: 'Linhas e colunas', words: 'tabela planilha', icon: TableIcon },
  { key: 'divider', label: 'Linha divisória', hint: 'Separa duas partes do texto', words: 'linha divisoria separador', icon: Minus },
  { key: 'h2', label: 'Título', hint: 'Começa um assunto novo', words: 'titulo h2 cabecalho', icon: Heading2 },
  { key: 'h3', label: 'Subtítulo', hint: 'Divide um assunto', words: 'subtitulo h3', icon: Heading3 },
  { key: 'list', label: 'Lista', hint: 'Itens com marcador', words: 'lista marcadores itens', icon: List },
  { key: 'numbers', label: 'Lista numerada', hint: 'Passo a passo', words: 'lista numerada passos', icon: ListOrdered },
  { key: 'quote', label: 'Citação', hint: 'Fala de alguém', words: 'citacao frase aspas', icon: Quote },
  { key: 'code', label: 'Código', hint: 'Texto técnico', words: 'codigo', icon: Code },
]

const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function matchItems(query: string): InsertItem[] {
  const wanted = plain(query).trim()
  return wanted ? ITEMS.filter((item) => item.words.split(' ').some((word) => word.startsWith(wanted)) || plain(item.label).startsWith(wanted)) : ITEMS
}

/** Tudo que não precisa perguntar nada antes. Imagem e vídeo ficam com o editor. */
export function runInsert(editor: Editor, key: InsertKey) {
  const chain = editor.chain().focus()
  if (key === 'h2') chain.setHeading({ level: 2 }).run()
  else if (key === 'h3') chain.setHeading({ level: 3 }).run()
  else if (key === 'list') chain.toggleBulletList().run()
  else if (key === 'numbers') chain.toggleOrderedList().run()
  else if (key === 'quote') chain.toggleBlockquote().run()
  else if (key === 'code') chain.toggleCodeBlock().run()
  else if (key === 'callout') chain.setCallout().run()
  else if (key === 'table') {
    chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
  } else if (key === 'divider') chain.setHorizontalRule().run()
  else if (key === 'button') insertBlock(editor, { type: 'buttonCard' }, true)
}

interface InsertMenuProps {
  items: InsertItem[]
  active: number
  style?: React.CSSProperties
  onPick: (key: InsertKey) => void
  onHover: (index: number) => void
}

export function InsertMenu({ items, active, style, onPick, onHover }: InsertMenuProps) {
  const listRef = useRef<HTMLDivElement>(null)
  // Aberto no fim da tela, o menu sairia cortado. Com chaves: no Chrome novo scrollIntoView devolve
  // uma Promise, e o React trataria o retorno do efeito como função de limpeza.
  useEffect(() => {
    listRef.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return (
    // mousedown sem efeito: o cursor continua no texto enquanto se escolhe.
    <div className="blog-insert" role="menu" aria-label="Inserir" style={style} ref={listRef} onMouseDown={(event) => event.preventDefault()}>
      {items.length === 0 && <p className="blog-insert__empty">Nada com esse nome.</p>}
      {items.map((item, index) => (
        <button
          key={item.key}
          type="button"
          role="menuitem"
          aria-label={item.label}
          className={index === active ? 'is-active' : ''}
          onMouseEnter={() => onHover(index)}
          onClick={() => onPick(item.key)}
        >
          <item.icon size={18} aria-hidden="true" />
          <span>
            <strong>{item.label}</strong>
            <small>{item.hint}</small>
          </span>
        </button>
      ))}
    </div>
  )
}
