import type { Editor, JSONContent } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

/** Põe um bloco no cursor e garante uma linha depois dele para continuar escrevendo. */
export function insertBlock(editor: Editor, content: JSONContent, select = false) {
  editor.chain().focus().insertContent(content).run()
  const { doc, tr, schema } = editor.state
  if (doc.lastChild?.type.name !== 'paragraph') editor.view.dispatch(tr.insert(doc.content.size, schema.nodes.paragraph.create()))
  if (!select) return
  // Deixa o bloco selecionado, para os campos dele aparecerem.
  const { $from } = editor.state.selection
  const before = $from.depth > 0 ? $from.before(1) : $from.pos
  const at = editor.state.doc.resolve(before)
  const position = at.nodeAfter?.type.name === content.type ? before : before - (at.nodeBefore?.nodeSize || 0)
  if (editor.state.doc.nodeAt(position)?.type.name === content.type) {
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, position)))
  }
}

/** Com um bloco selecionado (foto, vídeo, cartão do Ghost), o texto entra embaixo dele. Sem isto, a primeira letra apagaria o bloco. */
export function writeBelow(view: EditorView, text = ''): boolean {
  const { doc, schema, selection, tr } = view.state
  if (!(selection instanceof NodeSelection) || !selection.node.isBlock) return false
  const at = selection.to
  const next = doc.nodeAt(at)
  if (next?.type.name !== 'paragraph' || next.content.size) tr.insert(at, schema.nodes.paragraph.create())
  if (text) tr.insertText(text, at + 1)
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1 + text.length)).scrollIntoView())
  return true
}
