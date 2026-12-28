import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** websub = hub do Google; google = sitemap no Search Console; indexnow = Bing, Yandex e outros. */
export type SearchChannel = 'websub' | 'google' | 'indexnow';

export type ChannelResults = Partial<Record<SearchChannel, { at: string; error: string | null }>>;

/** O que já foi avisado aos buscadores, um registro por post do Ghost. */
@Entity('blog_search_notice')
export class BlogSearchNotice {
  @PrimaryColumn({ length: 24 })
  postId: string;

  @Column({ length: 191 })
  slug: string;

  /** `updated_at` do Ghost na versão avisada: se mudar, é preciso avisar de novo. */
  @Column({ length: 40 })
  version: string;

  @Column({ type: 'datetime', nullable: true })
  noticedAt: Date | null;

  /** Quando o servidor viu esta versão no site. null = avisou sem conseguir abrir o site. */
  @Column({ type: 'datetime', nullable: true })
  liveAt: Date | null;

  @Column({ type: 'simple-json' })
  channels: ChannelResults;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  /** Primeira vez que a Inspeção de URL do Google respondeu que o post está indexado. */
  @Column({ type: 'datetime', nullable: true })
  indexedAt: Date | null;

  @Column({ type: 'datetime', nullable: true })
  inspectedAt: Date | null;

  @Column({ type: 'datetime', nullable: true })
  crawledAt: Date | null;

  @Column({ type: 'varchar', length: 160, nullable: true })
  coverage: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
