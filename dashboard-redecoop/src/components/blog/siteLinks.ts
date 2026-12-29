import { environment } from '@/config/environment'

function siteOrigin(): string {
  return environment.websiteUrl.replace(/\/+$/, '')
}

export function blogSiteUrl(): string {
  return `${siteOrigin()}/blog`
}

/** Endereço público do post no site da RedeCoop (o site lê o Ghost e mostra em /blog/:slug). */
export function postSiteUrl(slug: string): string {
  return `${siteOrigin()}/blog/${encodeURIComponent(slug)}`
}

/** `redecooprs.com.br/blog/`, para mostrar antes do campo do endereço. */
export function postSitePrefix(): string {
  return `${new URL(siteOrigin()).host.replace(/^www\./, '')}/blog/`
}

/** Endereço curto, como aparece no resultado do Google. */
export function postSiteCrumb(slug: string): string {
  return `${new URL(siteOrigin()).host.replace(/^www\./, '')} › blog › ${slug || 'endereco-do-post'}`
}

/**
 * Abre a Inspeção de URL do Search Console já com o endereço do post.
 * Lá fica o botão "Solicitar indexação". A propriedade precisa ser a mesma cadastrada
 * no Search Console: `sc-domain:dominio` (propriedade de domínio) ou `https://dominio/`
 * (prefixo de URL). Ajuste com VITE_SEARCH_CONSOLE_PROPERTY se não for de domínio.
 */
export function searchConsoleInspectUrl(url: string): string {
  const configured = import.meta.env.VITE_SEARCH_CONSOLE_PROPERTY?.trim()
  const property = configured || `sc-domain:${new URL(siteOrigin()).hostname.replace(/^www\./, '')}`
  return `https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(property)}&id=${encodeURIComponent(url)}`
}
