import type { BlogPost, BlogResource, BlogStatus, BlogVisibility, BlogWrite } from '@/services/blog.service'
import { escapeHtml, plainText, sealCards } from './editor/ghostHtml'

/** Campos que a pessoa edita (e que vão para a cópia de segurança local). */
export interface BlogDraftFields {
  title: string
  html: string
  slug: string
  customExcerpt: string
  visibility: BlogVisibility
  featured: boolean
  publishedAt: string
  featureImage: string
  featureImageAlt: string
  featureImageCaption: string
  metaTitle: string
  metaDescription: string
  ogImage: string
  ogTitle: string
  ogDescription: string
  twitterImage: string
  twitterTitle: string
  twitterDescription: string
  canonicalUrl: string
  tagIds: string[]
  authorIds: string[]
}

export interface BlogDraft extends BlogDraftFields {
  /** Muda a cada documento carregado; é o sinal para o editor recarregar o texto. */
  key: string
  id: string | null
  resource: BlogResource
  status: BlogStatus
  updatedAt: string
  /** Legenda da capa como está no Ghost, que aceita HTML (crédito com link). Só é reescrita se o texto mudar. */
  captionHtml: string
  /** O endereço acompanha o título até o post ser publicado ou alguém escrever outro. */
  autoSlug: boolean
  /** Contadores de alteração. Comparados com `savedRev`, dizem o que falta salvar, inclusive o que mudou durante um salvamento. */
  rev: number
  htmlRev: number
  savedRev: number
  /** Alguém alterou o mesmo conteúdo em outro lugar. */
  conflict: boolean
}

export const UNTITLED = '(Sem título)'
export const TITLE_MAX = 255
export const EXCERPT_MAX = 300
export const ALT_MAX = 191

const EMPTY: BlogDraftFields = {
  title: '',
  html: '',
  slug: '',
  customExcerpt: '',
  visibility: 'public',
  featured: false,
  publishedAt: '',
  featureImage: '',
  featureImageAlt: '',
  featureImageCaption: '',
  metaTitle: '',
  metaDescription: '',
  ogImage: '',
  ogTitle: '',
  ogDescription: '',
  twitterImage: '',
  twitterTitle: '',
  twitterDescription: '',
  canonicalUrl: '',
  tagIds: [],
  authorIds: [],
}

/** Título → endereço, com a mesma regra do Ghost: sem acento, minúsculo e com hífens. */
export function slugify(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 185)
    .replace(/^-+|-+$/g, '')
}

/** `safra-2` é o endereço automático de "Safra" quando `safra` já existe. */
function followsTitle(slug: string, title: string): boolean {
  return slug.replace(/-\d+$/, '') === slugify(title) || slug === slugify(title) || /^(untitled|sem-titulo)(-\d+)?$/.test(slug)
}

export function emptyDraft(resource: BlogResource, authorId?: string): BlogDraft {
  return {
    ...EMPTY,
    authorIds: authorId ? [authorId] : [],
    key: `novo-${Date.now()}`,
    id: null,
    resource,
    status: 'draft',
    updatedAt: '',
    captionHtml: '',
    autoSlug: true,
    rev: 0,
    htmlRev: 0,
    savedRev: 0,
    conflict: false,
  }
}

export function statusOf(post: BlogPost): BlogStatus {
  return post.status === 'published' || post.status === 'scheduled' ? post.status : 'draft'
}

export function draftFromPost(post: BlogPost): BlogDraft {
  const status = statusOf(post)
  const title = post.title === UNTITLED ? '' : post.title
  return {
    key: `${post.id}-${post.updatedAt}`,
    id: post.id,
    resource: post.resource,
    status,
    updatedAt: post.updatedAt,
    title,
    html: post.html || '',
    slug: post.slug,
    customExcerpt: post.customExcerpt || '',
    visibility: post.visibility === 'members' || post.visibility === 'paid' ? post.visibility : 'public',
    featured: post.featured,
    publishedAt: post.publishedAt || '',
    featureImage: post.featureImage || '',
    featureImageAlt: post.featureImageAlt || '',
    featureImageCaption: plainText(post.featureImageCaption || ''),
    captionHtml: post.featureImageCaption || '',
    metaTitle: post.metaTitle || '',
    metaDescription: post.metaDescription || '',
    ogImage: post.ogImage || '',
    ogTitle: post.ogTitle || '',
    ogDescription: post.ogDescription || '',
    twitterImage: post.twitterImage || '',
    twitterTitle: post.twitterTitle || '',
    twitterDescription: post.twitterDescription || '',
    canonicalUrl: post.canonicalUrl || '',
    tagIds: post.tags.map((tag) => tag.id),
    authorIds: post.authors.map((author) => author.id),
    autoSlug: status === 'draft' && !post.publishedAt && followsTitle(post.slug, title),
    rev: 0,
    htmlRev: 0,
    savedRev: 0,
    conflict: false,
  }
}

export function isDirty(draft: BlogDraft): boolean {
  return draft.rev !== draft.savedRev
}

/** Post novo em que ainda não se escreveu nada: não vale criar rascunho no Ghost. */
export function isBlank(draft: BlogDraft): boolean {
  return !draft.id && !draft.title.trim() && !draft.html.trim() && !draft.customExcerpt.trim() && !draft.featureImage
}

export function editableFields(draft: BlogDraft): BlogDraftFields {
  return Object.fromEntries((Object.keys(EMPTY) as Array<keyof BlogDraftFields>).map((key) => [key, draft[key]])) as unknown as BlogDraftFields
}

/** Endereço que o post vai ter, já contando o que ainda não foi salvo. */
export function slugOf(draft: BlogDraft): string {
  if (!draft.autoSlug || (draft.slug && followsTitle(draft.slug, draft.title))) return draft.slug
  return slugify(draft.title)
}

export function toWrite(draft: BlogDraft): BlogWrite {
  const slug = slugOf(draft)
  const optional = (value: string) => value.trim() || null
  return {
    resource: draft.resource,
    status: draft.status,
    title: draft.title.trim() || UNTITLED,
    // Sem mudança no texto, o html fica de fora: o Ghost mantém o original intacto.
    ...(!draft.id || draft.htmlRev > draft.savedRev ? { html: sealCards(draft.html) } : {}),
    slug: (draft.autoSlug && slug === draft.slug ? '' : slugify(slug)) || undefined,
    customExcerpt: draft.customExcerpt.trim(),
    visibility: draft.visibility,
    featured: draft.featured,
    publishedAt: draft.status !== 'draft' && draft.publishedAt ? draft.publishedAt : undefined,
    featureImage: optional(draft.featureImage),
    featureImageAlt: optional(draft.featureImageAlt),
    featureImageCaption: draft.featureImageCaption === plainText(draft.captionHtml) ? undefined : optional(escapeHtml(draft.featureImageCaption)),
    metaTitle: optional(draft.metaTitle),
    metaDescription: optional(draft.metaDescription),
    ogImage: optional(draft.ogImage),
    ogTitle: optional(draft.ogTitle),
    ogDescription: optional(draft.ogDescription),
    twitterImage: optional(draft.twitterImage),
    twitterTitle: optional(draft.twitterTitle),
    twitterDescription: optional(draft.twitterDescription),
    canonicalUrl: optional(draft.canonicalUrl),
    tagIds: draft.tagIds,
    authorIds: draft.authorIds.length ? draft.authorIds : undefined,
    updatedAt: draft.updatedAt || undefined,
  }
}

/* Cópia de segurança neste navegador, para sessão que expira, internet que cai ou aba fechada. */

export interface BlogBackup {
  at: number
  fields: BlogDraftFields
}

const backupKey = (draft: BlogDraft) => `redecoop:blog:${draft.id || `novo-${draft.resource}`}`

export function writeBackup(draft: BlogDraft) {
  try {
    localStorage.setItem(backupKey(draft), JSON.stringify({ at: Date.now(), fields: editableFields(draft) }))
  } catch {
    // Sem espaço ou navegação privada: segue sem a cópia.
  }
}

export function clearBackup(draft: BlogDraft) {
  try {
    localStorage.removeItem(backupKey(draft))
  } catch {
    // idem
  }
}

/** Cópia que tem algo diferente do que foi carregado. */
export function readBackup(draft: BlogDraft): BlogBackup | null {
  try {
    const backup = JSON.parse(localStorage.getItem(backupKey(draft)) || 'null') as BlogBackup | null
    if (!backup?.fields) return null
    if (JSON.stringify(backup.fields) !== JSON.stringify(editableFields(draft))) return backup
  } catch {
    // Conteúdo ilegível: descarta.
  }
  clearBackup(draft)
  return null
}
