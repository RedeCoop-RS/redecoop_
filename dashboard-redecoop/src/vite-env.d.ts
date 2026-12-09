/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL: string
  readonly VITE_WS_URL: string
  readonly VITE_STORAGE_URL: string
  readonly VITE_WEBSITE_URL: string
  readonly VITE_DASHBOARD_URL: string
  /** Propriedade do Search Console. Padrão: sc-domain:<domínio do site>. */
  readonly VITE_SEARCH_CONSOLE_PROPERTY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
