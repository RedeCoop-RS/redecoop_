import { BlogSearchNotice } from '../entities/blog-search-notice.entity';
import { BlogPostRef } from '../ghost/ghost.types';
import { BlogSearchService } from './blog-search.service';
import { SearchEngineError } from './search-engines.client';

const SITE = 'https://redecooprs.com.br';
const ID = 'a'.repeat(24);
const NOW = new Date('2026-12-28T12:00:00.000Z').getTime();
const MINUTE = 60_000;

function post(extra: Partial<BlogPostRef> = {}): BlogPostRef {
  return {
    id: ID,
    slug: 'safra',
    status: 'published',
    visibility: 'public',
    updatedAt: '2026-12-28T11:59:00.000Z',
    publishedAt: '2026-12-28T11:59:00.000Z',
    canonicalUrl: null,
    ...extra,
  };
}

/** Site que já mostra as versões recebidas em `live`. */
function siteShowing(live: Map<string, string>) {
  return async (url: string) => {
    const path = url.replace(SITE, '');
    if (path === '/blog/feed.xml') {
      const entries = [...live].map(([slug, at]) => `<entry><id>${SITE}/blog/${slug}</id><updated>${at}</updated></entry>`);
      return { status: 200, body: `<feed><link rel="self" href="${SITE}/blog/feed.xml" />${entries.join('')}</feed>` };
    }
    if (path === '/sitemap.xml') return { status: 200, body: [...live.keys()].map((slug) => `<loc>${SITE}/blog/${slug}</loc>`).join('') };
    const at = live.get(path.replace('/blog/', ''));
    return at ? { status: 200, body: `<meta property="article:modified_time" content="${at}" />` } : { status: 404, body: '' };
  };
}

describe('BlogSearchService', () => {
  const env = { ...process.env };
  let rows: BlogSearchNotice[];
  let posts: BlogPostRef[];
  let live: Map<string, string>;
  let access: { credentials: any; property: string } | null;
  let service: BlogSearchService;
  let now: number;
  const engines = { pingHub: jest.fn(), indexNow: jest.fn() };
  const google = { access: jest.fn(async () => access), submit: jest.fn(), inspect: jest.fn() };
  const repo = {
    findBy: jest.fn(async (where: any) => rows.filter((row) => where.postId.value.includes(row.postId)).map((row) => ({ ...row }))),
    findOneBy: jest.fn(async (where: any) => {
      const found = rows.find((row) => row.postId === where.postId);
      return found ? { ...found } : null;
    }),
    create: jest.fn((value: any) => ({ ...value })),
    save: jest.fn(async (value: any) => {
      const copy = JSON.parse(JSON.stringify(value));
      for (const key of ['noticedAt', 'liveAt', 'indexedAt', 'inspectedAt', 'crawledAt']) copy[key] = copy[key] ? new Date(copy[key]) : null;
      rows = [...rows.filter((row) => row.postId !== value.postId), copy];
      return value;
    }),
    createQueryBuilder: jest.fn(() => {
      const chain: any = { where: () => chain, orderBy: () => chain, take: () => chain };
      chain.getMany = async () => rows.filter((row) => !row.indexedAt && row.noticedAt);
      return chain;
    }),
  };
  const blog = {
    recentPublic: jest.fn(async () => posts),
    reference: jest.fn(async (id: string) => posts.find((item) => item.id === id)),
  };

  /** Passa o tempo de 5 em 5 segundos, como o temporizador real. */
  async function wait(ms: number) {
    for (const end = now + ms; now <= end; now += 5000) {
      jest.setSystemTime(now);
      await service.tick(now);
    }
  }

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    now = NOW;
    process.env.WEBSITE_URL = SITE;
    delete process.env.BLOG_SEARCH_NOTIFY;
    delete process.env.BLOG_SEARCH_TEST_ORIGIN;
    rows = [];
    posts = [post()];
    live = new Map();
    access = null;
    for (const fn of [engines.pingHub, engines.indexNow, google.submit, google.inspect]) fn.mockReset().mockResolvedValue(undefined);
    repo.save.mockClear();
    service = new BlogSearchService(repo as any, blog as any, engines as any, google as any);
    service.http = siteShowing(live);
  });

  afterEach(() => jest.useRealTimers());
  afterAll(() => {
    process.env = env;
  });

  it('espera o post aparecer no site e avisa uma vez só', async () => {
    await wait(15_000);
    expect(engines.pingHub).not.toHaveBeenCalled();
    expect((await service.status(ID)).steps[0]).toMatchObject({ key: 'page', state: 'waiting' });

    live.set('safra', post().updatedAt);
    await wait(5000);
    expect(engines.pingHub).toHaveBeenCalledWith(`${SITE}/blog/feed.xml`);
    expect(engines.indexNow).toHaveBeenCalledWith(`${SITE}/blog/safra`);

    await wait(5 * MINUTE);
    expect(engines.pingHub).toHaveBeenCalledTimes(1);
    const view = await service.status(ID);
    expect(view.steps.map((item) => [item.key, item.state])).toEqual([
      ['page', 'done'],
      ['listed', 'done'],
      ['google', 'done'],
      ['indexnow', 'done'],
      ['indexed', 'off'],
    ]);
    expect(view.pending).toBe(false);
    expect(await service.summaries([ID])).toEqual({ [ID]: 'noticed' });
  });

  it('consultado no meio do envio, diz que está avisando, e não que o próximo aviso é daqui a 1 minuto', async () => {
    live.set('safra', post().updatedAt);
    let during: Awaited<ReturnType<BlogSearchService['status']>> | undefined;
    engines.pingHub.mockImplementation(async () => {
      during = await service.status(ID);
    });
    await wait(5000);
    expect(during).toMatchObject({ pending: true, nextAt: null, canNotify: false });
  });

  it('não repete o aviso depois de reiniciar a API', async () => {
    live.set('safra', post().updatedAt);
    await wait(5000);
    service = new BlogSearchService(repo as any, blog as any, engines as any, google as any);
    service.http = siteShowing(live);
    await wait(MINUTE);
    expect(engines.pingHub).toHaveBeenCalledTimes(1);
  });

  it('edições seguidas viram um aviso só, 10 minutos depois do anterior', async () => {
    live.set('safra', post().updatedAt);
    await wait(5000);
    for (const at of ['2026-12-28T12:01:00.000Z', '2026-12-28T12:02:00.000Z']) {
      posts = [post({ updatedAt: at })];
      live.set('safra', at);
      await wait(MINUTE);
    }
    expect(engines.indexNow).toHaveBeenCalledTimes(1);
    const view = await service.status(ID);
    expect(view.nextAt).toBe(new Date(NOW + 10 * MINUTE).toISOString());
    expect(view.steps[0].state).toBe('done');
    await wait(9 * MINUTE);
    expect(engines.indexNow).toHaveBeenCalledTimes(2);
    expect(rows[0].version).toBe('2026-12-28T12:02:00.000Z');
  });

  it('endereço novo é avisado na hora, sem esperar o intervalo', async () => {
    live.set('safra', post().updatedAt);
    await wait(5000);
    posts = [post({ slug: 'safra-de-verao', updatedAt: '2026-12-28T12:01:00.000Z' })];
    live.set('safra-de-verao', posts[0].updatedAt);
    await wait(35_000);
    expect(engines.indexNow).toHaveBeenLastCalledWith(`${SITE}/blog/safra-de-verao`);
  });

  it('repete só o canal que falhou, com espera crescente, e desiste', async () => {
    live.set('safra', post().updatedAt);
    engines.indexNow.mockRejectedValue(new SearchEngineError('O Bing recusou o aviso (500).'));
    await wait(5000);
    expect((await service.status(ID)).steps[3]).toMatchObject({ key: 'indexnow', state: 'failed', detail: 'O Bing recusou o aviso (500).' });
    await wait(3 * 60 * MINUTE);
    expect(engines.indexNow).toHaveBeenCalledTimes(4);
    expect(engines.pingHub).toHaveBeenCalledTimes(1);
  });

  it('avisa mesmo se o servidor não conseguir abrir o próprio site', async () => {
    service.http = async () => {
      throw new Error('ETIMEDOUT');
    };
    await wait(30_000);
    expect(engines.pingHub).not.toHaveBeenCalled();
    await wait(2 * MINUTE);
    expect(engines.pingHub).toHaveBeenCalledTimes(1);
    expect(rows[0].liveAt).toBeNull();
  });

  it('despublicar enquanto espera cancela o aviso', async () => {
    await wait(5000);
    posts = [];
    live.set('safra', post().updatedAt);
    // A ronda que percebe a mudança roda antes do envio.
    now += 30_000;
    await wait(MINUTE);
    expect(engines.pingHub).not.toHaveBeenCalled();
  });

  it('banco fora do ar: não envia, para não repetir o aviso sem parar', async () => {
    live.set('safra', post().updatedAt);
    repo.save.mockRejectedValue(new Error('ECONNREFUSED'));
    await wait(5 * MINUTE);
    expect(engines.pingHub).not.toHaveBeenCalled();
    repo.save.mockReset().mockImplementation(async (value: any) => {
      rows = [value];
      return value;
    });
    await wait(MINUTE);
    expect(engines.pingHub).toHaveBeenCalledTimes(1);
  });

  it('ignora texto restrito ou que aponta outro endereço como original', async () => {
    posts = [post({ visibility: 'members' }), post({ id: 'b'.repeat(24), slug: 'copia', canonicalUrl: 'https://outro.site/texto' })];
    live.set('safra', post().updatedAt).set('copia', post().updatedAt);
    await wait(MINUTE);
    expect(engines.pingHub).not.toHaveBeenCalled();
    expect(await service.status('b'.repeat(24))).toMatchObject({ enabled: false, reason: expect.stringContaining('URL canônica') });
  });

  it('com o Search Console: entrega o sitemap e mostra quando entrou no Google', async () => {
    access = { credentials: {}, property: 'sc-domain:redecooprs.com.br' };
    google.inspect.mockResolvedValue({ indexed: false, coverage: 'O URL não é reconhecido pelo Google', crawledAt: null });
    live.set('safra', post().updatedAt);
    await wait(5000);
    expect(google.submit).toHaveBeenCalledWith(access, `${SITE}/sitemap.xml`);
    expect((await service.status(ID)).steps[4]).toMatchObject({ state: 'waiting', detail: 'O URL não é reconhecido pelo Google' });

    google.inspect.mockResolvedValue({ indexed: true, coverage: 'Enviada e indexada', crawledAt: '2026-12-28T12:20:00Z' });
    await wait(40 * MINUTE);
    expect(await service.summaries([ID])).toEqual({ [ID]: 'indexed' });
    expect((await service.status(ID)).steps[4]).toMatchObject({ state: 'done', detail: 'Enviada e indexada' });
  });

  it('“avisar agora” funciona para post antigo e segura cliques repetidos', async () => {
    const old = '2025-01-10T09:00:00.000Z';
    posts = [post({ updatedAt: old, publishedAt: old })];
    live.set('safra', old);
    blog.recentPublic.mockResolvedValue([]);
    await wait(MINUTE);
    expect((await service.status(ID)).steps[2]).toMatchObject({ key: 'google', state: 'off' });
    const view = await service.notifyNow(ID);
    expect(engines.pingHub).toHaveBeenCalledTimes(1);
    expect(view.steps[2].state).toBe('done');
    await expect(service.notifyNow(ID)).rejects.toThrow(/Espere 1 minuto/);
    blog.recentPublic.mockImplementation(async () => posts);
  });

  it('fica desligado em ambiente local', async () => {
    process.env.WEBSITE_URL = 'http://localhost:5173';
    service.onModuleInit();
    service.kick();
    expect(engines.pingHub).not.toHaveBeenCalled();
    expect(await service.status(ID)).toMatchObject({ enabled: false, steps: [], reason: expect.stringContaining('Ambiente local') });
    expect(await service.summaries([ID])).toEqual({});
    await expect(service.notifyNow(ID)).rejects.toThrow(/Ambiente local/);
  });

  it('sem as tabelas novas, diz para rodar as migrações e não derruba a lista', async () => {
    const missing = Object.assign(new Error("Table 'blog_search_notice' doesn't exist"), { code: 'ER_NO_SUCH_TABLE' });
    repo.findBy.mockRejectedValueOnce(missing);
    repo.findOneBy.mockRejectedValueOnce(missing);
    expect(await service.summaries([ID])).toEqual({});
    expect(await service.status(ID)).toMatchObject({ enabled: false, reason: expect.stringContaining('migrações') });
  });
});
