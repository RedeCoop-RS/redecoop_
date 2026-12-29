import { environment } from '@/config/environment'
import type { GhostPost } from '@/types'

interface GhostResponse {
  posts: GhostPost[]
  meta?: { pagination: { page: number; limit: number; pages: number; total: number } }
}

class GhostNotFoundError extends Error {}

async function ghostFetch<T>(path: string): Promise<T> {
  const url = `${environment.ghostUrl}/ghost/api/content${path}`
  const response = await fetch(url, {
    headers: { 'Accept-Version': 'v6.0' },
  })
  if (response.status === 404) throw new GhostNotFoundError('Ghost API error: 404')
  if (!response.ok) throw new Error(`Ghost API error: ${response.status}`)
  return response.json() as Promise<T>
}

export function rewriteGhostAssetUrl(url?: string): string {
  if (!url) return ''
  if (url.startsWith('http')) return url
  if (url.startsWith('/')) return `${environment.ghostUrl}${url}`
  return url
}

export function rewriteGhostHtml(html: string): string {
  if (!html) return ''
  return html
    .replace(/(src|href)="\/content\//g, `$1="${environment.ghostUrl}/content/`)
    .replace(/(src|href)="\/media\//g, `$1="${environment.ghostUrl}/media/`)
    // Os botões do player do Ghost só funcionam com o script do tema dele: usa os do navegador.
    .replace(/<(video|audio)\b(?![^>]*\bcontrols\b)/g, '<$1 controls')
}

export function isGhostCaptionPlaceholder(caption?: string) {
  if (!caption) return true
  return /add a caption/i.test(caption.trim())
}

export const ghostService = {
  async getPosts(limit = 50, page = 1, order?: string): Promise<GhostResponse> {
    const params = new URLSearchParams({
      key: environment.ghostApiKey,
      limit: String(limit),
      page: String(page),
      include: 'tags,authors',
    })
    if (order) params.set('order', order)
    return ghostFetch(`/posts/?${params}`)
  },

  /** Posts marcados como "Destaque" no painel vêm primeiro; depois, os mais recentes. */
  async getRecentPosts(limit = 3): Promise<GhostPost[]> {
    const { posts } = await this.getPosts(limit, 1, 'featured desc, published_at desc')
    return posts
  },

  /** `null` só quando o post não existe. Falha de rede ou do Ghost lança erro. */
  async getPostBySlug(slug: string): Promise<GhostPost | null> {
    const params = new URLSearchParams({
      key: environment.ghostApiKey,
      include: 'tags,authors',
    })
    try {
      const data = await ghostFetch<{ posts: GhostPost[] }>(
        `/posts/slug/${slug}/?${params}`,
      )
      return data.posts[0] ?? null
    } catch (error) {
      if (error instanceof GhostNotFoundError) return null
      throw error
    }
  },
}
