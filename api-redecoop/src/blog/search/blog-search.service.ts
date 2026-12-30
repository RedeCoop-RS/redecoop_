import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BlogService } from '../blog.service';
import { BlogSearchNotice, SearchChannel } from '../entities/blog-search-notice.entity';
import { BlogPostRef } from '../ghost/ghost.types';
import { GoogleAccess, GoogleSearchConsoleService } from './google-search-console.service';
import { checkLive, LiveCheck } from './live-check';
import { SearchEngineError, SearchEnginesClient } from './search-engines.client';
import { fetchSearchHttp, SearchHttp } from './search-http';
import { searchOffReason, siteOrigin } from './search-site';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const TICK_MS = 5 * SECOND;
const SCAN_MS = 30 * SECOND;
const INSPECT_MS = 5 * MINUTE;
/** Só posts alterados nas últimas 48h geram aviso: ligar o recurso não dispara o blog inteiro. */
const WINDOW_MS = 48 * HOUR;
/** Intervalo mínimo entre avisos da mesma página (recomendação da Yandex para o IndexNow). */
const GAP_MS = 10 * MINUTE;
/** Esperas antes de repetir um canal que falhou. Depois da última, desiste até o post mudar. */
const RETRY_MS = [2 * MINUTE, 10 * MINUTE, HOUR];
/** Site inalcançável a partir do servidor por este número de tentativas: avisa mesmo sem conferir. */
const BLIND_AFTER = 12;
const PEEK_MS = 4 * SECOND;

const MISSING_TABLES = 'Falta criar as tabelas do aviso aos buscadores: rode as migrações da API (npm run migration:run:prod).';

export type SearchStepKey = 'page' | 'listed' | 'google' | 'indexnow' | 'indexed';

export interface SearchStep {
  key: SearchStepKey;
  state: 'done' | 'waiting' | 'failed' | 'off';
  at: string | null;
  detail: string | null;
}

export interface BlogSearchView {
  /** false = nada a acompanhar; `reason` diz por quê. */
  enabled: boolean;
  reason: string | null;
  url: string | null;
  steps: SearchStep[];
  /** Há passo em andamento que muda em segundos: vale consultar de novo logo. */
  pending: boolean;
  /** Próximo aviso, quando está esperando o intervalo entre avisos. */
  nextAt: string | null;
  canNotify: boolean;
  googleConnected: boolean;
}

export type SearchSummary = 'waiting' | 'noticed' | 'indexed';

interface Job {
  post: BlogPostRef;
  /** Canais a repetir; null = aviso completo. */
  only: SearchChannel[] | null;
  /** Pedido pelo painel: vale também para post antigo, fora da janela de 48h. */
  manual: boolean;
  checks: number;
  nextAt: number;
  /** Post avisado há pouco e editado de novo: espera o intervalo entre avisos. */
  resting?: boolean;
}

/** De 5 em 5 segundos nos primeiros 2 minutos (o normal é menos de 20s); depois vai espaçando. */
function waitFor(checks: number): number {
  if (checks < 24) return 0;
  return checks < 44 ? 30 * SECOND : 5 * MINUTE;
}

function step(
  key: SearchStepKey,
  state: SearchStep['state'],
  at: Date | string | null = null,
  detail: string | null = null,
): SearchStep {
  return { key, state, at: at ? new Date(at).toISOString() : null, detail };
}

function isMissingTable(error: unknown): boolean {
  return (error as { code?: string })?.code === 'ER_NO_SUCH_TABLE';
}

/**
 * Avisa os buscadores sozinho quando um post entra no ar ou muda.
 *
 * Olha o Ghost, e não só os cliques no painel, porque post agendado é publicado pelo próprio Ghost e
 * alguém pode publicar pelo Ghost Admin. Para cada versão nova: espera o site mostrar o post (página,
 * feed e sitemap) e então avisa o hub do Google (WebSub), o Search Console (se conectado) e o
 * IndexNow (Bing e outros). O que já foi avisado fica em `blog_search_notice`.
 */
@Injectable()
export class BlogSearchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BlogSearchService.name);
  private readonly jobs = new Map<string, Job>();
  private readonly peeks = new Map<string, { until: number; version: string; check: LiveCheck }>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private scanAt = 0;
  private inspectAt = 0;
  private lastWarning = '';
  /** Trocado nos testes. */
  http: SearchHttp = fetchSearchHttp;

  constructor(
    @InjectRepository(BlogSearchNotice)
    private readonly notices: Repository<BlogSearchNotice>,
    private readonly blog: BlogService,
    private readonly engines: SearchEnginesClient,
    private readonly google: GoogleSearchConsoleService,
  ) {}

  onModuleInit() {
    const off = searchOffReason();
    if (off) {
      this.logger.log(off);
      return;
    }
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Algo mudou pelo painel: procura já, sem esperar a próxima ronda. */
  kick(): void {
    if (!this.timer) return;
    this.scanAt = 0;
    void this.tick();
  }

  async tick(now = Date.now()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      if (now >= this.scanAt) {
        this.scanAt = now + SCAN_MS;
        await this.scan(now);
      }
      for (const job of [...this.jobs.values()]) {
        if (job.nextAt <= now) await this.run(job, now);
      }
      if (now >= this.inspectAt) {
        this.inspectAt = now + INSPECT_MS;
        await this.inspectPending(now);
      }
      this.lastWarning = '';
    } catch (error) {
      if (isMissingTable(error)) this.scanAt = now + 5 * MINUTE;
      this.warn(isMissingTable(error) ? MISSING_TABLES : this.message(error));
    } finally {
      this.running = false;
    }
  }

  /** Situação de um post nos buscadores, para o painel. */
  async status(postId: string): Promise<BlogSearchView> {
    const post = await this.blog.reference(postId);
    const reason = searchOffReason() || this.skipReason(post);
    if (reason) return this.closed(reason, post);
    try {
      return await this.describe(post, Date.now());
    } catch (error) {
      if (isMissingTable(error)) return this.closed(MISSING_TABLES, post);
      throw error;
    }
  }

  /** Resumo para a lista de posts. Falha aqui não pode derrubar a lista. */
  async summaries(postIds: string[]): Promise<Record<string, SearchSummary>> {
    if (!postIds.length || searchOffReason()) return {};
    try {
      const rows = await this.notices.findBy({ postId: In(postIds) });
      const result: Record<string, SearchSummary> = {};
      for (const row of rows) {
        if (row.indexedAt) result[row.postId] = 'indexed';
        else if (row.noticedAt) result[row.postId] = 'noticed';
      }
      for (const id of postIds) if (this.jobs.has(id) && !result[id]) result[id] = 'waiting';
      return result;
    } catch (error) {
      this.warn(isMissingTable(error) ? MISSING_TABLES : this.message(error));
      return {};
    }
  }

  /** Botão "Avisar de novo" do painel. */
  async notifyNow(postId: string): Promise<BlogSearchView> {
    const post = await this.blog.reference(postId);
    const reason = searchOffReason() || this.skipReason(post);
    if (reason) throw new BadRequestException(reason);
    const now = Date.now();
    const row = await this.notices.findOneBy({ postId });
    if (row?.noticedAt && now - row.noticedAt.getTime() < MINUTE) {
      throw new BadRequestException('Os buscadores acabaram de ser avisados. Espere 1 minuto para avisar de novo.');
    }
    this.jobs.set(postId, { post, only: null, manual: true, checks: 0, nextAt: 0 });
    await this.tick();
    return this.status(postId);
  }

  private async scan(now: number): Promise<void> {
    const posts = (await this.blog.recentPublic(new Date(now - WINDOW_MS))).filter((post) => !this.skipReason(post));
    const rows = posts.length ? await this.notices.findBy({ postId: In(posts.map((post) => post.id)) }) : [];
    const connected = posts.length > 0 && Boolean(await this.google.access());
    for (const post of posts) {
      if (this.jobs.get(post.id)?.post.updatedAt === post.updatedAt) continue;
      const row = rows.find((item) => item.postId === post.id);
      const job: Job = { post, only: null, manual: false, checks: 0, nextAt: now };
      if (row?.version === post.updatedAt) {
        const missing = this.channels(connected).filter((channel) => !row.channels[channel] || row.channels[channel].error);
        const wait = RETRY_MS[row.attempts - 1];
        this.jobs.delete(post.id);
        if (!missing.length || !wait || !row.noticedAt) continue;
        job.only = missing;
        job.nextAt = row.noticedAt.getTime() + wait;
      } else if (row?.noticedAt && row.slug === post.slug) {
        job.nextAt = Math.max(now, row.noticedAt.getTime() + GAP_MS);
        job.resting = job.nextAt > now;
      }
      this.jobs.set(post.id, job);
    }
    // Despublicado ou excluído enquanto esperava: não há mais o que avisar.
    for (const [id, job] of this.jobs) {
      if (!job.manual && !posts.some((post) => post.id === id)) this.jobs.delete(id);
    }
  }

  private async run(job: Job, now: number): Promise<void> {
    const { post } = job;
    job.resting = false;
    const check = await checkLive(siteOrigin(), post.slug, post.updatedAt, this.http);
    this.peeks.set(post.id, { until: now + PEEK_MS, version: post.updatedAt, check });
    if (!check.listed && !(check.unreachable && job.checks >= BLIND_AFTER)) {
      job.checks += 1;
      job.nextAt = now + waitFor(job.checks);
      return;
    }

    const access = await this.google.access();
    const channels = job.only || this.channels(Boolean(access));
    const row = (await this.notices.findOneBy({ postId: post.id })) || this.blank(post);
    if (row.slug !== post.slug) row.indexedAt = null;
    row.channels = job.only ? { ...row.channels } : {};
    row.attempts = job.only ? row.attempts + 1 : 1;
    row.slug = post.slug;
    row.version = post.updatedAt;
    row.noticedAt = new Date(now);
    row.liveAt = check.listed ? new Date(now) : null;
    // Grava antes de enviar: se o banco falhar, nada sai, e o mesmo aviso não se repete sem parar.
    job.nextAt = now + MINUTE;
    await this.notices.save(row);
    await Promise.all(
      channels.map(async (channel) => {
        const error = await this.notify(channel, check, access);
        row.channels[channel] = { at: new Date().toISOString(), error };
      }),
    );
    await this.notices.save(row);
    this.jobs.delete(post.id);
    const failed = channels.filter((channel) => row.channels[channel].error);
    if (failed.length) this.logger.warn(`/blog/${post.slug}: ${failed.map((channel) => row.channels[channel].error).join(' ')}`);
    else this.logger.log(`Buscadores avisados: /blog/${post.slug} (${channels.join(', ')}).`);
  }

  /** null = aceito; texto = motivo da recusa. */
  private async notify(channel: SearchChannel, check: LiveCheck, access: GoogleAccess | null): Promise<string | null> {
    try {
      if (channel === 'websub') await this.engines.pingHub(check.feedUrl);
      else if (channel === 'indexnow') await this.engines.indexNow(check.url);
      else if (access) await this.google.submit(access, check.sitemapUrl);
      return null;
    } catch (error) {
      if (error instanceof SearchEngineError) return error.message;
      return `Erro inesperado: ${this.message(error).slice(0, 160)}`;
    }
  }

  /** Pergunta ao Google sobre os avisados nos últimos 30 dias que ainda não apareceram como indexados. */
  private async inspectPending(now: number): Promise<void> {
    const access = await this.google.access();
    if (!access) return;
    const rows = await this.notices
      .createQueryBuilder('notice')
      .where('notice.indexed_at IS NULL AND notice.noticed_at > :since', { since: new Date(now - 30 * 24 * HOUR) })
      .orderBy('notice.inspected_at', 'ASC')
      .take(20)
      .getMany();
    const due = rows.filter((row) => {
      const every = now - row.noticedAt.getTime() < 24 * HOUR ? 30 * MINUTE : 12 * HOUR;
      return !row.inspectedAt || now - row.inspectedAt.getTime() >= every;
    });
    for (const row of due.slice(0, 5)) await this.inspect(row, access, now);
  }

  private async inspect(row: BlogSearchNotice, access: GoogleAccess, now: number): Promise<void> {
    row.inspectedAt = new Date(now);
    try {
      const found = await this.google.inspect(access, `${siteOrigin()}/blog/${row.slug}`);
      row.coverage = found.coverage;
      row.crawledAt = found.crawledAt ? new Date(found.crawledAt) : null;
      row.indexedAt = found.indexed ? row.indexedAt || new Date(now) : null;
    } catch (error) {
      row.coverage = this.message(error).slice(0, 160);
    }
    await this.notices.save(row);
  }

  private async describe(post: BlogPostRef, now: number): Promise<BlogSearchView> {
    const access = await this.google.access();
    const job = this.jobs.get(post.id);
    const saved = await this.notices.findOneBy({ postId: post.id });
    const row = saved?.version === post.updatedAt && !job?.manual ? saved : null;
    const live = row?.liveAt ? null : await this.peek(post, now);
    const recent = Math.max(new Date(post.updatedAt).getTime(), new Date(post.publishedAt || 0).getTime()) > now - WINDOW_MS;
    // Sem registro e sem trabalho na fila: ou a próxima ronda pega, ou é post de antes do recurso.
    const queued = Boolean(job) || (!row && recent);

    const notice = (key: 'google' | 'indexnow', channels: SearchChannel[]): SearchStep => {
      if (!row) {
        return queued ? step(key, 'waiting') : step(key, 'off', null, 'Publicado antes dos avisos automáticos.');
      }
      const sent = channels.map((channel) => row.channels[channel]).filter(Boolean);
      const accepted = sent.filter((item) => !item.error);
      if (accepted.length) return step(key, 'done', accepted[0].at);
      return sent.length ? step(key, 'failed', sent[0].at, sent[0].error) : step(key, 'waiting');
    };

    const nextAt = job?.resting ? new Date(job.nextAt).toISOString() : null;
    // O mesmo minuto de espera que notifyNow() cobra: sem isso o botão aparece ativo e só dá erro.
    const justNoticed = Boolean(saved?.noticedAt && now - saved.noticedAt.getTime() < MINUTE);
    const steps: SearchStep[] = [
      !live || live.page ? step('page', 'done', row?.liveAt) : step('page', 'waiting', null, live.problem),
      !live || live.listed ? step('listed', 'done', row?.liveAt) : step('listed', 'waiting', null, live.page ? live.problem : null),
      notice('google', ['google', 'websub']),
      notice('indexnow', ['indexnow']),
      await this.indexed(post, saved, access, now),
    ];
    return {
      enabled: true,
      reason: null,
      url: live?.url || `${siteOrigin()}/blog/${post.slug}`,
      steps,
      pending: !nextAt && steps.slice(0, 4).some((item) => item.state === 'waiting'),
      nextAt,
      canNotify: (!job || Boolean(nextAt)) && !justNoticed,
      googleConnected: Boolean(access),
    };
  }

  private async indexed(
    post: BlogPostRef,
    saved: BlogSearchNotice | null,
    access: GoogleAccess | null,
    now: number,
  ): Promise<SearchStep> {
    if (!access) return step('indexed', 'off');
    const row = saved || this.blank(post);
    const stale = !row.inspectedAt || now - row.inspectedAt.getTime() > (row.indexedAt ? 24 * HOUR : 2 * MINUTE);
    if (stale) await this.inspect(row, access, now);
    return row.indexedAt
      ? step('indexed', 'done', row.crawledAt || row.indexedAt, row.coverage)
      : step('indexed', 'waiting', row.crawledAt, row.coverage);
  }

  /** Consulta rápida ao site para o painel, com cache de poucos segundos. */
  private async peek(post: BlogPostRef, now: number): Promise<LiveCheck> {
    const hit = this.peeks.get(post.id);
    if (hit && hit.until > now && hit.version === post.updatedAt) return hit.check;
    const check = await checkLive(siteOrigin(), post.slug, post.updatedAt, this.http);
    if (this.peeks.size > 200) this.peeks.clear();
    this.peeks.set(post.id, { until: now + PEEK_MS, version: post.updatedAt, check });
    return check;
  }

  private channels(googleConnected: boolean): SearchChannel[] {
    return googleConnected ? ['websub', 'google', 'indexnow'] : ['websub', 'indexnow'];
  }

  private skipReason(post: BlogPostRef): string | null {
    if (post.status !== 'published') return 'O post ainda não está publicado.';
    if (post.visibility !== 'public') return 'Só posts abertos a todos vão para o Google. Este está restrito a membros.';
    const canonical = (post.canonicalUrl || '').trim();
    if (/^https?:\/\//i.test(canonical) && canonical !== `${siteOrigin()}/blog/${post.slug}`) {
      return 'Este texto aponta outro endereço como original (URL canônica), então o Google mostra o de lá.';
    }
    return null;
  }

  private closed(reason: string, post: BlogPostRef): BlogSearchView {
    const site = siteOrigin();
    return {
      enabled: false,
      reason,
      url: site ? `${site}/blog/${post.slug}` : null,
      steps: [],
      pending: false,
      nextAt: null,
      canNotify: false,
      googleConnected: false,
    };
  }

  private blank(post: BlogPostRef): BlogSearchNotice {
    return this.notices.create({
      postId: post.id,
      slug: post.slug,
      version: '',
      noticedAt: null,
      liveAt: null,
      channels: {},
      attempts: 0,
      indexedAt: null,
      inspectedAt: null,
      crawledAt: null,
      coverage: null,
    });
  }

  private warn(message: string) {
    if (message === this.lastWarning) return;
    this.lastWarning = message;
    this.logger.warn(`Aviso aos buscadores: ${message}`);
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
