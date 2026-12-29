import { checkLive } from './live-check';
import { SearchHttp } from './search-http';

const SITE = 'https://site.test';
const VERSION = '2026-12-28T02:44:05.000Z';
// O site lê a Content API, que escreve a mesma hora de outro jeito.
const SAME_TIME = '2026-12-28T02:44:05.000+00:00';
const OLDER = '2026-12-27T10:00:00.000+00:00';

function web(files: Record<string, string | number>): SearchHttp {
  return async (url) => {
    const value = files[url.replace(SITE, '')] ?? 404;
    return typeof value === 'number' ? { status: value, body: '' } : { status: 200, body: value };
  };
}

const page = (modified = SAME_TIME, extra = '') => `<html><head>
  <meta name="robots" content="index, follow, max-image-preview:large" />
  <link rel="canonical" href="${SITE}/blog/safra" />
  <meta property="article:modified_time" content="${modified}" />${extra}</head></html>`;
const feed = (updated = VERSION) => `<feed><link rel="self" type="application/atom+xml" href="${SITE}/blog/feed.xml" />
  <updated>2026-12-28T09:00:00.000Z</updated>
  <entry><id>${SITE}/blog/safra-2</id><updated>2026-12-28T09:00:00.000Z</updated></entry>
  <entry><id>${SITE}/blog/safra</id><updated>${updated}</updated></entry></feed>`;
const sitemap = `<urlset><url><loc>${SITE}/blog/safra</loc></url></urlset>`;

describe('checkLive', () => {
  const check = (files: Record<string, string | number>) => checkLive(SITE, 'safra', VERSION, web(files));

  it('aprova quando página, feed e sitemap têm a versão', async () => {
    const result = await check({ '/blog/safra': page(), '/blog/feed.xml': feed(), '/sitemap.xml': sitemap });
    expect(result).toMatchObject({
      page: true,
      listed: true,
      problem: null,
      url: `${SITE}/blog/safra`,
      feedUrl: `${SITE}/blog/feed.xml`,
      sitemapUrl: `${SITE}/sitemap.xml`,
    });
  });

  it('usa o endereço que o site declara (site sem www, painel com www)', async () => {
    const www = 'https://www.site.test';
    const result = await checkLive(www, 'safra', VERSION, (url) =>
      web({ '/blog/safra': page(), '/blog/feed.xml': feed(), '/sitemap.xml': sitemap })(url.replace(www, SITE)),
    );
    expect(result).toMatchObject({ listed: true, url: `${SITE}/blog/safra`, sitemapUrl: `${SITE}/sitemap.xml` });
  });

  it.each([
    ['404', { '/blog/safra': 404 }, /ainda não apareceu/],
    ['versão anterior', { '/blog/safra': page(OLDER) }, /versão anterior/],
    ['página sem o post', { '/blog/safra': '<html></html>' }, /sem o conteúdo/],
    ['noindex', { '/blog/safra': page().replace('index, follow, max-image-preview:large', 'noindex, nofollow') }, /noindex/],
  ])('reprova a página: %s', async (_name, files, problem) => {
    const result = await check(files as Record<string, string | number>);
    expect(result.page).toBe(false);
    expect(result.unreachable).toBe(false);
    expect(result.problem).toMatch(problem);
  });

  it.each([
    ['feed com a versão anterior', { '/blog/feed.xml': feed(OLDER), '/sitemap.xml': sitemap }, /feed/],
    ['feed fora do ar', { '/blog/feed.xml': 502, '/sitemap.xml': sitemap }, /feed/],
    ['sitemap sem o post', { '/blog/feed.xml': feed(), '/sitemap.xml': '<urlset></urlset>' }, /sitemap/],
  ])('página no ar, mas %s', async (_name, files, problem) => {
    const result = await check({ '/blog/safra': page(), ...(files as Record<string, string | number>) });
    expect(result).toMatchObject({ page: true, listed: false });
    expect(result.problem).toMatch(problem);
  });

  it('separa falha de rede de post ausente', async () => {
    const result = await checkLive(SITE, 'safra', VERSION, async () => {
      throw new Error('ECONNREFUSED');
    });
    expect(result).toMatchObject({ page: false, unreachable: true });
  });
});
