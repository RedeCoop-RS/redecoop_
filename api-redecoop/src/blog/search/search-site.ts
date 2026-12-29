import { isIP } from 'net';

/** Origem do site público (WEBSITE_URL), sem barra no final. */
export function siteOrigin(): string | null {
  try {
    return new URL((process.env.WEBSITE_URL || '').trim()).origin;
  } catch {
    return null;
  }
}

/**
 * Servidor de mentira que recebe os avisos no lugar dos buscadores (e2e/scripts/fake-search.mjs).
 * Só para testes: com ele definido, nada sai para a internet.
 */
export function searchTestOrigin(): string | null {
  return process.env.BLOG_SEARCH_TEST_ORIGIN?.trim().replace(/\/+$/, '') || null;
}

/** Por que os avisos estão desligados aqui, ou null se estão ligados. */
export function searchOffReason(): string | null {
  if (process.env.BLOG_SEARCH_NOTIFY?.trim() === '0') {
    return 'Avisos aos buscadores desligados no servidor (BLOG_SEARCH_NOTIFY=0).';
  }
  const site = siteOrigin();
  if (!site) return 'Falta a variável WEBSITE_URL no servidor da API.';
  if (searchTestOrigin()) return null;
  const { protocol, hostname } = new URL(site);
  const local = !hostname.includes('.') || /\.(local|test|localhost)$/.test(hostname) || isIP(hostname.replace(/^\[|\]$/g, '')) > 0;
  if (local || protocol !== 'https:') {
    return `Ambiente local (${site}): nada é enviado ao Google daqui. No site de verdade os avisos saem sozinhos.`;
  }
  return null;
}
