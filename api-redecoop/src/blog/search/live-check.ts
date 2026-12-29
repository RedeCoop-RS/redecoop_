import { SearchHttp } from './search-http';

export interface LiveCheck {
  /** A página do post responde com esta versão. */
  page: boolean;
  /** O post está no sitemap e no feed que os buscadores leem. */
  listed: boolean;
  /** O servidor não conseguiu abrir o site (rede), diferente de "ainda não apareceu". */
  unreachable: boolean;
  problem: string | null;
  /** Endereços como o próprio site declara (canônica da página e `self` do feed). */
  url: string;
  feedUrl: string;
  sitemapUrl: string;
}

/** Valor de `attr` na tag `<name ...>` que contém todos os pares pedidos, em qualquer ordem. */
function tagValue(html: string, name: string, match: Record<string, string>, attr: string): string | null {
  for (const [tag] of html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))) {
    const attrs = new Map([...tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1].toLowerCase(), m[2]]));
    if (Object.entries(match).every(([key, value]) => attrs.get(key) === value)) return attrs.get(attr) ?? null;
  }
  return null;
}

function atLeast(value: string | null | undefined, wanted: number): boolean {
  return Boolean(value) && new Date(value).getTime() >= wanted;
}

/**
 * Abre o site como um buscador faria. Avisar antes de a página, o feed e o sitemap mostrarem a
 * versão nova seria pior que não avisar: o buscador viria na hora e encontraria 404 ou o texto antigo.
 */
export async function checkLive(site: string, slug: string, version: string, http: SearchHttp): Promise<LiveCheck> {
  const wanted = new Date(version).getTime();
  const get = (path: string) => http(`${site}${path}`, { headers: { 'Cache-Control': 'no-cache' } });
  const base: LiveCheck = {
    page: false,
    listed: false,
    unreachable: false,
    problem: null,
    url: `${site}/blog/${slug}`,
    feedUrl: `${site}/blog/feed.xml`,
    sitemapUrl: `${site}/sitemap.xml`,
  };
  try {
    const page = await get(`/blog/${slug}`);
    if (page.status !== 200) {
      return { ...base, problem: `A página ainda não apareceu no site (resposta ${page.status}).` };
    }
    const modified = tagValue(page.body, 'meta', { property: 'article:modified_time' }, 'content');
    if (!modified) return { ...base, problem: 'O site respondeu, mas sem o conteúdo do post.' };
    if (!atLeast(modified, wanted)) return { ...base, problem: 'O site ainda mostra a versão anterior do post.' };
    if (/noindex/i.test(tagValue(page.body, 'meta', { name: 'robots' }, 'content') || '')) {
      return { ...base, problem: 'A página está marcada para não aparecer no Google (noindex).' };
    }
    const canonical = tagValue(page.body, 'link', { rel: 'canonical' }, 'href');
    const url = canonical?.startsWith('http') ? canonical : base.url;
    const origin = new URL(url).origin;
    const found = { ...base, page: true, url, feedUrl: `${origin}/blog/feed.xml`, sitemapUrl: `${origin}/sitemap.xml` };

    const [feed, sitemap] = await Promise.all([get('/blog/feed.xml'), get('/sitemap.xml')]);
    const entry = feed.status === 200 ? feed.body.split('<entry>').find((part) => part.includes(`<id>${url}</id>`)) : null;
    if (!atLeast(entry && /<updated>([^<]+)<\/updated>/.exec(entry)?.[1], wanted)) {
      return { ...found, problem: 'O post está no ar; falta aparecer no feed do blog.' };
    }
    if (sitemap.status !== 200 || !sitemap.body.includes(`<loc>${url}</loc>`)) {
      return { ...found, problem: 'O post está no ar; falta aparecer no sitemap.' };
    }
    return { ...found, listed: true, feedUrl: tagValue(feed.body, 'link', { rel: 'self' }, 'href') || found.feedUrl };
  } catch {
    return { ...base, unreachable: true, problem: 'O servidor não conseguiu abrir o site para conferir.' };
  }
}
