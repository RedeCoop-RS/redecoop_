/**
 * Tradução entre o HTML do Ghost e o HTML que o editor entende.
 *
 * O Ghost tem cartões que o painel não edita (galeria, link em destaque, produto…). Em vez de
 * desmontá-los, cada um vira um bloco fechado que guarda o HTML original e volta igual ao salvar.
 */

const RAW = 'data-ghost-card'

const CARD_LABEL: Array<[string, string]> = [
  ['kg-gallery-card', 'Galeria de fotos'],
  ['kg-bookmark-card', 'Link em destaque'],
  ['kg-toggle-card', 'Pergunta e resposta'],
  ['kg-video-card', 'Vídeo'],
  ['kg-audio-card', 'Áudio'],
  ['kg-file-card', 'Arquivo para baixar'],
  ['kg-product-card', 'Produto'],
  ['kg-header-card', 'Cabeçalho'],
  ['kg-signup-card', 'Formulário de cadastro'],
  ['kg-cta-card', 'Chamada'],
  ['kg-code-card', 'Código'],
  ['kg-embed-card', 'Conteúdo de outro site'],
]

/** Documento sem vida: não roda script nem carrega imagem. */
function parse(html: string): HTMLElement {
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body
}

export function plainText(html: string): string {
  // Sem o espaço, o fim de um bloco grudaria no começo do outro.
  const spaced = html.replace(/<br\b[^>]*>|<\/(?:p|h[1-6]|li|div|blockquote|pre|td|th|figcaption)>/gi, '$& ')
  return (parse(spaced).textContent || '').replace(/\s+/g, ' ').trim()
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

/** Vídeo que o editor sabe mostrar: YouTube ou Vimeo. */
export function videoEmbedUrl(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`)
  } catch {
    return null
  }
  const host = parsed.hostname.replace(/^(www|m)\./, '')
  const parts = parsed.pathname.split('/').filter(Boolean)
  if (host === 'youtu.be' && parts[0]) return `https://www.youtube-nocookie.com/embed/${parts[0]}`
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id = parsed.searchParams.get('v') || (['embed', 'shorts', 'live', 'v'].includes(parts[0]) ? parts[1] : '')
    return id ? `https://www.youtube-nocookie.com/embed/${id}` : null
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = parts.find((part) => /^\d+$/.test(part))
    return id ? `https://player.vimeo.com/video/${id}` : null
  }
  return null
}

export function youtubeThumb(embedUrl: string): string | null {
  const id = /youtube(?:-nocookie)?\.com\/embed\/([\w-]+)/.exec(embedUrl)?.[1]
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null
}

function isEditable(card: Element): boolean {
  if (card.matches('.kg-image-card, .kg-callout-card, .kg-button-card')) return true
  const frames = card.querySelectorAll('iframe')
  return card.matches('.kg-embed-card') && frames.length === 1 && Boolean(videoEmbedUrl(frames[0].getAttribute('src') || ''))
}

/** Convertidos de volta pelo Ghost, estes perdem links ou cores. Como HTML, saem idênticos no site. */
function losesDetail(card: Element): boolean {
  if (card.matches('.kg-signup-card, .kg-cta-card')) return true
  return card.matches('.kg-toggle-card') && Boolean(card.querySelector('.kg-toggle-content :is(a, b, strong, i, em, u, ul, ol, br, img), .kg-toggle-content p + p'))
}

function pack(raw: string, doc: Document): Element {
  const holder = doc.createElement('div')
  holder.setAttribute(RAW, encodeURIComponent(raw))
  return holder
}

/** Trechos entre `<!--kg-card-begin: html-->` e `<!--kg-card-end: html-->`. */
function packHtmlCards(body: HTMLElement) {
  const starts = [...body.childNodes].filter((node) => node.nodeType === Node.COMMENT_NODE && /^\s*kg-card-begin:/.test(node.nodeValue || ''))
  for (const start of starts) {
    const kind = (start.nodeValue || '').split(':')[1]?.trim()
    const inside: ChildNode[] = []
    let node = start.nextSibling
    while (node && !(node.nodeType === Node.COMMENT_NODE && /^\s*kg-card-end:/.test(node.nodeValue || ''))) {
      inside.push(node)
      node = node.nextSibling
    }
    const end = node
    const holder = body.ownerDocument.createElement('div')
    holder.append(...inside)
    const only = holder.children.length === 1 && plainText(holder.innerHTML) === plainText(holder.children[0].outerHTML) ? holder.children[0] : null
    // Tabela não tem cartão próprio no Ghost: ele guarda como HTML, mas aqui dá para editar.
    if (kind === 'markdown') start.replaceWith(...holder.childNodes)
    else if (only?.tagName === 'TABLE') start.replaceWith(only)
    else start.replaceWith(pack(`<!--kg-card-begin: html-->${holder.innerHTML}<!--kg-card-end: html-->`, body.ownerDocument))
    end?.parentNode?.removeChild(end)
  }
}

function packCards(body: HTMLElement) {
  packHtmlCards(body)
  for (const card of body.querySelectorAll('.kg-card')) {
    if (!body.contains(card) || isEditable(card)) continue
    const raw = losesDetail(card) ? `<!--kg-card-begin: html-->${card.outerHTML}<!--kg-card-end: html-->` : card.outerHTML
    card.replaceWith(pack(raw, body.ownerDocument))
  }
}

/** Para enviar à API: ela reconhece cada cartão fechado e o devolve ao post sem tirar nada. */
export function sealCards(html: string): string {
  const body = parse(html)
  packCards(body)
  return body.innerHTML
}

export function toEditorHtml(html: string): string {
  const body = parse(html)
  const doc = body.ownerDocument
  packCards(body)
  for (const text of body.querySelectorAll('.kg-callout-text')) {
    // Texto do destaque é corrido: parágrafos viram quebra de linha.
    const blocks = [...text.children].filter((child) => child.tagName === 'P')
    if (blocks.length) text.innerHTML = blocks.map((block) => block.innerHTML).join('<br>')
  }
  // O título do post já é o H1 da página; dentro do texto os títulos vão de H2 a H4.
  for (const heading of body.querySelectorAll('h1, h5, h6')) {
    const next = doc.createElement(heading.tagName === 'H1' ? 'h2' : 'h4')
    next.innerHTML = heading.innerHTML
    heading.replaceWith(next)
  }
  return body.innerHTML
}

export function toGhostHtml(html: string): string {
  const body = parse(html)
  body.querySelectorAll('figure[data-uploading]').forEach((figure) => figure.remove())
  for (const table of body.querySelectorAll('table')) {
    table.removeAttribute('style')
    table.querySelectorAll('colgroup').forEach((group) => group.remove())
    for (const cell of table.querySelectorAll('td, th')) {
      if (cell.getAttribute('colspan') === '1') cell.removeAttribute('colspan')
      if (cell.getAttribute('rowspan') === '1') cell.removeAttribute('rowspan')
      if (cell.children.length === 1 && cell.children[0].tagName === 'P') cell.innerHTML = cell.children[0].innerHTML
    }
  }
  const text = body.innerHTML.replace(new RegExp(`<div ${RAW}="([^"]*)"></div>`, 'g'), (_match, raw: string) => decodeURIComponent(raw))
  // Editor vazio devolve um parágrafo em branco.
  return /^(<p><\/p>)*$/.test(text) ? '' : text
}

/** Texto colado do Word, do Google Docs ou de outra página. */
export function cleanPastedHtml(html: string): { html: string; lostImages: number } {
  const body = parse(html)
  // O Google Docs embrulha tudo num <b> que não é negrito.
  for (const wrapper of body.querySelectorAll<HTMLElement>('b[id^="docs-internal-guid"], b[style*="font-weight:normal"], b[style*="font-weight: normal"]')) {
    wrapper.replaceWith(...wrapper.childNodes)
  }
  let lostImages = 0
  for (const image of body.querySelectorAll('img')) {
    if (/^https?:\/\//i.test(image.getAttribute('src') || '')) continue
    image.remove()
    lostImages += 1
  }
  return { html: toEditorHtml(body.innerHTML), lostImages }
}

export interface GhostCardInfo {
  label: string
  text: string
  images: string[]
}

/** O que mostrar no lugar de um cartão que só o Ghost edita. Nada do HTML dele entra na página do painel. */
export function describeCard(raw: string): GhostCardInfo {
  const body = parse(raw)
  body.querySelectorAll('script, style, svg').forEach((node) => node.remove())
  const label = CARD_LABEL.find(([name]) => body.querySelector(`.${name}`))?.[1] || 'HTML'
  const images = [...body.querySelectorAll('img')].map((image) => image.getAttribute('src') || '').filter((src) => /^https?:\/\//i.test(src))
  return { label, text: (body.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140), images: images.slice(0, 4) }
}
