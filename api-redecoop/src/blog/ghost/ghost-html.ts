import { randomUUID } from 'crypto';
import sanitizeHtml = require('sanitize-html');

const ALLOWED_TAGS = [
  'p',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'ul',
  'ol',
  'li',
  'strong',
  'em',
  'u',
  's',
  'del',
  'code',
  'pre',
  'a',
  'img',
  'figure',
  'figcaption',
  'div',
  'span',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'iframe',
];

const IFRAME_HOSTS = ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com'];

/** O que os cartões do Ghost usam além do texto comum. Script e `on...` ficam de fora. */
const CARD_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    ...ALLOWED_TAGS,
    ...['b', 'i', 'small', 'button', 'form', 'input', 'label', 'video', 'audio', 'source'],
    ...['svg', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon'],
  ],
  allowedAttributes: {
    a: ['href', 'target', 'rel', 'download'],
    img: ['src', 'srcset', 'sizes', 'alt', 'loading'],
    iframe: ['src', 'allow', 'allowfullscreen', 'frameborder', 'scrolling', 'loading'],
    video: ['src', 'poster', 'playsinline', 'preload', 'controls', 'loop', 'muted', 'autoplay'],
    audio: ['src', 'preload', 'controls'],
    source: ['src', 'type'],
    input: ['type', 'name', 'min', 'max', 'value', 'placeholder', 'required'],
    button: ['type'],
    '*': ['class', 'id', 'title', 'width', 'height', 'style', 'role', 'data-*', 'aria-*'],
    ...Object.fromEntries(
      ['svg', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon'].map((tag) => [
        tag,
        ['xmlns', 'viewBox', 'd', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'points', 'fill', 'stroke', 'stroke-*', 'fill-*', 'clip-*'],
      ]),
    ),
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['http', 'https', 'data'], video: ['http', 'https', 'data'] },
  parseStyleAttributes: false,
  // Sem valor também conta: `download`, `playsinline`, `data-kg-custom-thumbnail`.
  nonBooleanAttributes: [],
  // `viewBox` é com B maiúsculo.
  parser: { lowerCaseAttributeNames: false },
};

/** Cartão que o painel não edita (galeria, arquivo, HTML...): viaja inteiro, codificado, dentro deste atributo. */
const SEALED_CARD = /<div data-ghost-card="([^"]*)"><\/div>/g;
const HTML_CARD = /^<!--kg-card-begin: html-->([\s\S]*)<!--kg-card-end: html-->$/;

export function hasSealedCard(html: string | null | undefined): boolean {
  return Boolean(html?.includes('<div data-ghost-card="'));
}

/** A mesma marcação, escrita de um jeito só: o navegador troca `async` por `async=""`, aspas e `&nbsp;` ao ler. */
function canonical(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: false,
    allowedAttributes: false,
    allowedSchemesAppliedToAttributes: [],
    allowVulnerableTags: true,
    parseStyleAttributes: false,
    nonBooleanAttributes: [],
  }).trim();
}

/** O que já está no post volta igual, até com script (quem pôs lá foi o dono do Ghost). O que não está passa pelo filtro. */
function openCard(sealed: string, stored: string): string {
  let raw: string;
  try {
    raw = decodeURIComponent(sealed);
  } catch {
    return '';
  }
  if (stored.includes(canonical(raw))) return raw;
  const inside = HTML_CARD.exec(raw)?.[1];
  const clean = sanitizeHtml(inside ?? raw, CARD_OPTIONS);
  return inside === undefined ? clean : `<!--kg-card-begin: html-->${clean}<!--kg-card-end: html-->`;
}

/** HTML do painel antes de ir ao Ghost. `stored` é o HTML que o post tem lá agora. */
export function sanitizeBlogHtml(input: string | null | undefined, stored = ''): string {
  const cards: string[] = [];
  const key = randomUUID();
  const known = hasSealedCard(input) ? canonical(stored) : '';
  const marked = (input || '').replace(SEALED_CARD, (_tag, sealed: string) => {
    cards.push(openCard(sealed, known));
    return `<div class="${key}-${cards.length - 1}"></div>`;
  });
  const clean = sanitizeHtml(marked, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ['href', 'name', 'target', 'rel', 'class'],
      img: ['src', 'alt', 'title', 'width', 'height', 'class', 'loading'],
      iframe: ['src', 'title', 'width', 'height', 'allow', 'allowfullscreen', 'frameborder', 'class'],
      td: ['colspan', 'rowspan', 'align'],
      th: ['colspan', 'rowspan', 'align'],
      '*': ['class'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https'] },
    allowProtocolRelative: false,
    allowedIframeHostnames: IFRAME_HOSTS,
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }),
    },
  }).trim();
  return clean.replace(new RegExp(`<div class="${key}-(\\d+)"></div>`, 'g'), (_tag, index: string) => cards[Number(index)]);
}

export function readingStats(source: string | null | undefined): { wordCount: number; readingTime: number } {
  const text = (source || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
  const wordCount = text ? text.split(' ').filter(Boolean).length : 0;
  const readingTime = wordCount === 0 ? 0 : Math.max(1, Math.round(wordCount / 200));
  return { wordCount, readingTime };
}
