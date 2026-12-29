import { generateKeyPairSync } from 'crypto';
import { verify } from 'jsonwebtoken';
import { readFileSync } from 'fs';
import { join } from 'path';
import { INDEXNOW_KEY, SearchEngineError, SearchEnginesClient } from './search-engines.client';
import { SearchHttp } from './search-http';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const credentials = { email: 'painel@projeto.iam.gserviceaccount.com', privateKey, keyId: 'chave-1' };

describe('SearchEnginesClient', () => {
  let http: jest.Mock<ReturnType<SearchHttp>, Parameters<SearchHttp>>;
  let client: SearchEnginesClient;
  const reply = (status: number, body: unknown = '') => ({ status, body: typeof body === 'string' ? body : JSON.stringify(body) });

  beforeEach(() => {
    delete process.env.BLOG_SEARCH_TEST_ORIGIN;
    http = jest.fn();
    client = new SearchEnginesClient(http);
  });

  it('avisa o hub no formato do WebSub', async () => {
    http.mockResolvedValue(reply(204));
    await client.pingHub('https://site.test/blog/feed.xml');
    const [url, request] = http.mock.calls[0];
    expect(url).toBe('https://pubsubhubbub.appspot.com/');
    expect(Object.fromEntries(new URLSearchParams(request.body))).toEqual({
      'hub.mode': 'publish',
      'hub.url': 'https://site.test/blog/feed.xml',
    });
  });

  it('avisa o IndexNow com a chave que o site publica', async () => {
    http.mockResolvedValue(reply(202));
    await client.indexNow('https://site.test/blog/safra');
    expect(JSON.parse(http.mock.calls[0][1].body)).toEqual({
      host: 'site.test',
      key: INDEXNOW_KEY,
      keyLocation: `https://site.test/${INDEXNOW_KEY}.txt`,
      urlList: ['https://site.test/blog/safra'],
    });
    const file = join(__dirname, '../../../../website-redecoop/public', `${INDEXNOW_KEY}.txt`);
    expect(readFileSync(file, 'utf8').trim()).toBe(INDEXNOW_KEY);
  });

  it.each([
    [403, /não encontrou o arquivo/],
    [429, /esperar/],
    [500, /recusou o aviso \(500\)/],
  ])('explica a recusa %s do IndexNow', async (status, message) => {
    http.mockResolvedValue(reply(status));
    await expect(client.indexNow('https://site.test/blog/safra')).rejects.toThrow(message);
  });

  it('assina o JWT da conta de serviço e reaproveita o token', async () => {
    http.mockImplementation(async (url) =>
      url === 'https://oauth2.googleapis.com/token' ? reply(200, { access_token: 'tok', expires_in: 3600 }) : reply(200),
    );
    await client.submitSitemap(credentials, 'sc-domain:site.test', 'https://site.test/sitemap.xml');
    await client.submitSitemap(credentials, 'sc-domain:site.test', 'https://site.test/blog/feed.xml');

    const tokenCalls = http.mock.calls.filter(([url]) => url.includes('/token'));
    expect(tokenCalls).toHaveLength(1);
    const form = new URLSearchParams(tokenCalls[0][1].body);
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    expect(verify(form.get('assertion'), publicKey, { algorithms: ['RS256'] })).toMatchObject({
      iss: credentials.email,
      aud: 'https://oauth2.googleapis.com/token',
      scope: 'https://www.googleapis.com/auth/webmasters',
    });
    const [url, request] = http.mock.calls[1];
    expect(request.method).toBe('PUT');
    expect(request.headers.Authorization).toBe('Bearer tok');
    expect(url).toBe(
      'https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Asite.test/sitemaps/https%3A%2F%2Fsite.test%2Fsitemap.xml',
    );
  });

  it('lê a inspeção de URL', async () => {
    http.mockImplementation(async (url) =>
      url.includes('/token')
        ? reply(200, { access_token: 'tok' })
        : reply(200, {
            inspectionResult: {
              indexStatusResult: { verdict: 'PASS', coverageState: 'Enviada e indexada', lastCrawlTime: '2026-12-28T03:00:00Z' },
            },
          }),
    );
    expect(await client.inspect(credentials, 'sc-domain:site.test', 'https://site.test/blog/safra')).toEqual({
      indexed: true,
      coverage: 'Enviada e indexada',
      crawledAt: '2026-12-28T03:00:00Z',
    });
    expect(http.mock.calls[1][0]).toBe('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect');
  });

  it('diz o que falta quando o Google recusa', async () => {
    const answers = (status: number, message: string) =>
      http.mockImplementation(async (url) => (url.includes('/token') ? reply(200, { access_token: 'tok' }) : reply(status, { error: { message } })));
    answers(403, 'Google Search Console API has not been used in project 123 before or it is disabled.');
    await expect(client.listSites(credentials)).rejects.toThrow(/ativar a “Google Search Console API”/);
    answers(403, 'User does not have sufficient permission');
    await expect(client.listSites(credentials)).rejects.toThrow(/não tem permissão total/);
  });

  it('não deixa erro de rede ou chave quebrada vazar', async () => {
    http.mockRejectedValue(new Error('ECONNRESET'));
    await expect(client.pingHub('https://site.test/blog/feed.xml')).rejects.toBeInstanceOf(SearchEngineError);
    await expect(client.listSites({ ...credentials, privateKey: 'x' })).rejects.toThrow(/chave privada/);
  });

  it('manda tudo para o servidor de teste quando configurado', async () => {
    process.env.BLOG_SEARCH_TEST_ORIGIN = 'http://127.0.0.1:4999/';
    http.mockResolvedValue(reply(200, { access_token: 'tok', siteEntry: [] }));
    await client.pingHub('https://site.test/blog/feed.xml');
    await client.indexNow('https://site.test/blog/safra');
    await client.listSites(credentials);
    expect(http.mock.calls.every(([url]) => url.startsWith('http://127.0.0.1:4999/'))).toBe(true);
    delete process.env.BLOG_SEARCH_TEST_ORIGIN;
  });
});
