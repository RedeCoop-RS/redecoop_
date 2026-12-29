import { sign } from 'jsonwebtoken';
import { fetchSearchHttp, SearchHttp, SearchHttpResponse } from './search-http';
import { searchTestOrigin } from './search-site';

export interface GoogleCredentials {
  email: string;
  privateKey: string;
  keyId?: string;
}

export interface GoogleSite {
  property: string;
  permission: string;
}

export interface GoogleInspection {
  indexed: boolean;
  coverage: string | null;
  crawledAt: string | null;
}

/** Recusa de um buscador, com o motivo em português para o painel. */
export class SearchEngineError extends Error {}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/webmasters';

/**
 * Chave do IndexNow. É pública por definição: o buscador confere que o arquivo
 * `<chave>.txt` existe no site (website-redecoop/public). Trocar aqui exige trocar lá.
 */
export const INDEXNOW_KEY = '70d1f7f5b5e6ee08017cb0f4816d2c91';

/** Clientes dos buscadores. Cada método lança SearchEngineError quando o aviso não foi aceito. */
export class SearchEnginesClient {
  private cached: { email: string; token: string; expires: number } | null = null;

  constructor(private readonly http: SearchHttp = fetchSearchHttp) {}

  /** WebSub: avisa o hub do Google que o feed mudou; o hub busca o feed na hora. */
  async pingHub(feedUrl: string): Promise<void> {
    const fake = searchTestOrigin();
    const result = await this.send(fake ? `${fake}/hub` : 'https://pubsubhubbub.appspot.com/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ 'hub.mode': 'publish', 'hub.url': feedUrl }).toString(),
    });
    if (result.status >= 300) throw new SearchEngineError(`O hub do Google recusou o aviso (${result.status}).`);
  }

  /** IndexNow: Bing, Yandex, Seznam e Naver compartilham o mesmo aviso. O Google não participa. */
  async indexNow(url: string): Promise<void> {
    const fake = searchTestOrigin();
    const { origin, host } = new URL(url);
    const result = await this.send(fake ? `${fake}/indexnow` : 'https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key: INDEXNOW_KEY, keyLocation: `${origin}/${INDEXNOW_KEY}.txt`, urlList: [url] }),
    });
    if (result.status < 300) return;
    if (result.status === 403) throw new SearchEngineError(`O Bing não encontrou o arquivo ${INDEXNOW_KEY}.txt no site.`);
    if (result.status === 429) throw new SearchEngineError('O Bing pediu para esperar (muitos avisos seguidos).');
    throw new SearchEngineError(`O Bing recusou o aviso (${result.status}).`);
  }

  /** Sites do Search Console que a conta de serviço enxerga. */
  async listSites(credentials: GoogleCredentials): Promise<GoogleSite[]> {
    const data = await this.google(credentials, 'GET', '/webmasters/v3/sites');
    return (Array.isArray(data?.siteEntry) ? data.siteEntry : []).map((site: any) => ({
      property: String(site?.siteUrl || ''),
      permission: String(site?.permissionLevel || ''),
    }));
  }

  /** Entrega o sitemap (ou o feed) ao Search Console: é o pedido oficial para o Google reler o arquivo. */
  async submitSitemap(credentials: GoogleCredentials, property: string, sitemapUrl: string): Promise<void> {
    const path = `/webmasters/v3/sites/${encodeURIComponent(property)}/sitemaps/${encodeURIComponent(sitemapUrl)}`;
    await this.google(credentials, 'PUT', path);
  }

  /** Inspeção de URL: o que o Google sabe hoje sobre o endereço. */
  async inspect(credentials: GoogleCredentials, property: string, url: string): Promise<GoogleInspection> {
    const data = await this.google(credentials, 'POST', '/v1/urlInspection/index:inspect', {
      inspectionUrl: url,
      siteUrl: property,
      languageCode: 'pt-BR',
    });
    const status = data?.inspectionResult?.indexStatusResult || {};
    return {
      indexed: status.verdict === 'PASS',
      coverage: status.coverageState ? String(status.coverageState).slice(0, 160) : null,
      crawledAt: status.lastCrawlTime || null,
    };
  }

  private async google(credentials: GoogleCredentials, method: string, path: string, body?: unknown): Promise<any> {
    const token = await this.token(credentials);
    const base = searchTestOrigin() || (path.startsWith('/webmasters/') ? 'https://www.googleapis.com' : 'https://searchconsole.googleapis.com');
    const result = await this.send(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = this.json(result);
    if (result.status < 300) return data;
    const detail = String(data?.error?.message || '').slice(0, 200);
    if (result.status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(result.body)) {
      throw new SearchEngineError('Falta ativar a “Google Search Console API” no projeto da conta de serviço (Google Cloud).');
    }
    if (result.status === 403) {
      throw new SearchEngineError(`${credentials.email} não tem permissão total neste site do Search Console.`);
    }
    throw new SearchEngineError(`O Search Console respondeu com erro ${result.status}${detail ? `: ${detail}` : ''}.`);
  }

  /** Conta de serviço: JWT assinado (RS256) trocado por um token de 1 hora. */
  private async token(credentials: GoogleCredentials): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (this.cached?.email === credentials.email && this.cached.expires - 60 > now) return this.cached.token;
    let assertion: string;
    try {
      assertion = sign({ iss: credentials.email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }, credentials.privateKey, {
        algorithm: 'RS256',
        ...(credentials.keyId ? { keyid: credentials.keyId } : {}),
      });
    } catch {
      throw new SearchEngineError('A chave privada do arquivo JSON não é válida.');
    }
    const fake = searchTestOrigin();
    const result = await this.send(fake ? `${fake}/token` : TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    });
    const data = this.json(result);
    if (result.status >= 300 || !data?.access_token) {
      throw new SearchEngineError('O Google recusou a conta de serviço. Gere outra chave JSON e tente de novo.');
    }
    this.cached = { email: credentials.email, token: data.access_token, expires: now + Number(data.expires_in || 3600) };
    return this.cached.token;
  }

  private async send(url: string, request: Parameters<SearchHttp>[1]): Promise<SearchHttpResponse> {
    try {
      return await this.http(url, request);
    } catch {
      throw new SearchEngineError(`Sem resposta de ${new URL(url).host}.`);
    }
  }

  private json(result: SearchHttpResponse): any {
    try {
      return result.body ? JSON.parse(result.body) : null;
    } catch {
      return null;
    }
  }
}
