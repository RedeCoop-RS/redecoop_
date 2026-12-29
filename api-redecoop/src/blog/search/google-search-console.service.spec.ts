import { BadRequestException } from '@nestjs/common';
import { BlogCryptoService } from '../crypto/blog-crypto.service';
import { GoogleSearchConsoleService, parseServiceAccount, pickProperty } from './google-search-console.service';
import { SearchEngineError } from './search-engines.client';

const JSON_KEY = JSON.stringify({
  type: 'service_account',
  private_key_id: 'k1',
  private_key: '-----BEGIN PRIVATE KEY-----\nsegredo\n-----END PRIVATE KEY-----\n',
  client_email: 'painel@projeto.iam.gserviceaccount.com',
});

describe('GoogleSearchConsoleService', () => {
  const env = { ...process.env };
  let stored: any = null;
  const engines = { listSites: jest.fn(), submitSitemap: jest.fn(), inspect: jest.fn() };
  const repo = {
    find: jest.fn(async () => (stored ? [stored] : [])),
    create: (value: any) => value,
    save: jest.fn(async (value: any) => (stored = { id: 1, ...value })),
    delete: jest.fn(async () => (stored = null)),
  };
  const service = new GoogleSearchConsoleService(repo as any, new BlogCryptoService(), engines as any);

  beforeEach(() => {
    process.env.WEBSITE_URL = 'https://redecooprs.com.br';
    process.env.GHOST_ENCRYPTION_KEY = 'chave-de-teste-do-blog';
    stored = null;
    engines.listSites.mockReset().mockResolvedValue([{ property: 'sc-domain:redecooprs.com.br', permission: 'siteFullUser' }]);
    engines.submitSitemap.mockReset().mockResolvedValue(undefined);
  });
  afterAll(() => {
    process.env = env;
  });

  it('conecta, entrega sitemap e feed, e guarda a chave cifrada', async () => {
    const view = await service.connect(7, JSON_KEY);
    expect(view).toEqual({
      connected: true,
      account: 'painel@projeto.iam.gserviceaccount.com',
      property: 'sc-domain:redecooprs.com.br',
      error: null,
      noticesOff: null,
    });
    expect(engines.submitSitemap.mock.calls.map((call) => call[2])).toEqual([
      'https://redecooprs.com.br/sitemap.xml',
      'https://redecooprs.com.br/blog/feed.xml',
    ]);
    expect(JSON.stringify(stored)).not.toContain('segredo');
    expect(JSON.stringify(view)).not.toContain('PRIVATE KEY');
    expect((await service.access()).credentials.privateKey).toContain('segredo');
    expect((await service.disconnect()).connected).toBe(false);
  });

  it('explica o que falta quando a conta não tem acesso ao site', async () => {
    for (const sites of [[], [{ property: 'sc-domain:redecooprs.com.br', permission: 'siteRestrictedUser' }]]) {
      engines.listSites.mockResolvedValue(sites);
      await expect(service.connect(7, JSON_KEY)).rejects.toThrow(/painel@projeto.*permissão “Total”/);
    }
    expect(stored).toBeNull();
  });

  it('recusa do Google vira 400 com o motivo', async () => {
    engines.listSites.mockRejectedValue(new SearchEngineError('Falta ativar a API.'));
    await expect(service.connect(7, JSON_KEY)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('não conecta a partir de ambiente local', async () => {
    process.env.WEBSITE_URL = 'http://localhost:5173';
    await expect(service.connect(7, JSON_KEY)).rejects.toThrow(/Ambiente local/);
  });

  it('só aceita o arquivo da conta de serviço', () => {
    for (const bad of ['', '{', '{"type":"authorized_user"}', 'AIzaSy…']) expect(() => parseServiceAccount(bad)).toThrow(/arquivo JSON/);
  });

  it('escolhe a propriedade que cobre o site', () => {
    const site = (property: string) => ({ property, permission: 'siteOwner' });
    const all = [site('https://outro.com/'), site('https://redecooprs.com.br/'), site('sc-domain:redecooprs.com.br')];
    expect(pickProperty(all, 'https://redecooprs.com.br').property).toBe('sc-domain:redecooprs.com.br');
    expect(pickProperty(all.slice(0, 2), 'https://www.redecooprs.com.br').property).toBe('https://redecooprs.com.br/');
    expect(pickProperty([site('sc-domain:redecooprs.com.br')], 'https://novo.redecooprs.com.br').property).toBe('sc-domain:redecooprs.com.br');
    expect(pickProperty(all.slice(0, 1), 'https://redecooprs.com.br')).toBeNull();
  });
});
