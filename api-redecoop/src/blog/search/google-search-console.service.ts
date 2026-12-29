import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BlogCryptoError, BlogCryptoService } from '../crypto/blog-crypto.service';
import { GoogleConnection } from '../entities/google-connection.entity';
import { GoogleCredentials, GoogleInspection, GoogleSite, SearchEngineError, SearchEnginesClient } from './search-engines.client';
import { searchOffReason, siteOrigin } from './search-site';

export interface GoogleConnectionView {
  connected: boolean;
  account: string | null;
  property: string | null;
  error: string | null;
  /** Por que os avisos automáticos estão desligados neste servidor; null = ligados. */
  noticesOff: string | null;
}

export interface GoogleAccess {
  credentials: GoogleCredentials;
  property: string;
}

/** Arquivo JSON que o Google Cloud entrega ao criar a chave da conta de serviço. */
export function parseServiceAccount(json: string): GoogleCredentials {
  let data: any = null;
  try {
    data = JSON.parse((json || '').trim());
  } catch {
    // cai na mensagem abaixo
  }
  const email = String(data?.client_email || '').trim();
  const privateKey = String(data?.private_key || '');
  if (data?.type !== 'service_account' || !email || !privateKey.includes('PRIVATE KEY')) {
    throw new BadRequestException('Cole o conteúdo inteiro do arquivo JSON da conta de serviço do Google.');
  }
  return { email, privateKey, keyId: data.private_key_id ? String(data.private_key_id) : undefined };
}

/** Propriedade do Search Console que cobre o site: a de domínio primeiro, depois a de prefixo de URL. */
export function pickProperty(sites: GoogleSite[], site: string): GoogleSite | null {
  const host = new URL(site).hostname.replace(/^www\./, '');
  const wanted = [`sc-domain:${host}`, `${site}/`, `https://${host}/`, `https://www.${host}/`];
  for (const property of wanted) {
    const found = sites.find((item) => item.property === property);
    if (found) return found;
  }
  return sites.find((item) => item.property.startsWith('sc-domain:') && host.endsWith(`.${item.property.slice(10)}`)) || null;
}

@Injectable()
export class GoogleSearchConsoleService {
  private readonly logger = new Logger(GoogleSearchConsoleService.name);

  constructor(
    @InjectRepository(GoogleConnection)
    private readonly connections: Repository<GoogleConnection>,
    private readonly crypto: BlogCryptoService,
    private readonly engines: SearchEnginesClient,
  ) {}

  async view(): Promise<GoogleConnectionView> {
    const row = await this.row();
    let error: string | null = null;
    try {
      if (row) this.open(row);
    } catch (cause) {
      error = this.message(cause);
    }
    return {
      connected: Boolean(row) && !error,
      account: row?.account || null,
      property: row?.property || null,
      error,
      noticesOff: searchOffReason(),
    };
  }

  /** Confere o acesso, entrega o sitemap e o feed ao Google e só então guarda a chave (cifrada). */
  async connect(userId: number, json: string): Promise<GoogleConnectionView> {
    const off = searchOffReason();
    if (off) throw new BadRequestException(off);
    const site = siteOrigin();
    const credentials = parseServiceAccount(json);
    const host = new URL(site).hostname;
    try {
      const found = pickProperty(await this.engines.listSites(credentials), site);
      if (!found || /restricted|unverified/i.test(found.permission)) {
        throw new SearchEngineError(
          `${credentials.email} ainda não tem acesso total a ${host} no Search Console. ` +
            'Abra Configurações → Usuários e permissões → Adicionar usuário, cole esse e-mail com permissão “Total” e tente de novo.',
        );
      }
      for (const file of ['/sitemap.xml', '/blog/feed.xml']) {
        await this.engines.submitSitemap(credentials, found.property, `${site}${file}`);
      }
      const row = await this.row();
      await this.connections.save(
        this.connections.create({
          ...(row ? { id: row.id } : {}),
          account: credentials.email,
          property: found.property,
          credentialsCipher: this.crypto.encrypt(JSON.stringify(credentials)),
          updatedByUserId: userId,
        }),
      );
    } catch (error) {
      if (error instanceof SearchEngineError || error instanceof BlogCryptoError) throw new BadRequestException(error.message);
      throw error;
    }
    this.logger.log(`Search Console conectado (${credentials.email}).`);
    return this.view();
  }

  async disconnect(): Promise<GoogleConnectionView> {
    const row = await this.row();
    if (row) await this.connections.delete(row.id);
    return this.view();
  }

  /** null = não conectado (ou a chave salva não abre mais; o motivo aparece em Conexão). */
  async access(): Promise<GoogleAccess | null> {
    const row = await this.row();
    if (!row) return null;
    try {
      return { credentials: this.open(row), property: row.property };
    } catch (error) {
      this.logger.warn(`Search Console: ${this.message(error)}`);
      return null;
    }
  }

  submit(access: GoogleAccess, sitemapUrl: string): Promise<void> {
    return this.engines.submitSitemap(access.credentials, access.property, sitemapUrl);
  }

  inspect(access: GoogleAccess, url: string): Promise<GoogleInspection> {
    return this.engines.inspect(access.credentials, access.property, url);
  }

  private open(row: GoogleConnection): GoogleCredentials {
    return JSON.parse(this.crypto.decrypt(row.credentialsCipher));
  }

  private async row(): Promise<GoogleConnection | null> {
    const rows = await this.connections.find({ order: { id: 'ASC' }, take: 1 });
    return rows[0] || null;
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
