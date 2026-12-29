import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Conta de serviço do Google com acesso ao Search Console do site. */
@Entity('google_connection')
export class GoogleConnection {
  @PrimaryGeneratedColumn()
  id: number;

  /** E-mail da conta de serviço (aparece no painel). */
  @Column({ length: 255 })
  account: string;

  /** `sc-domain:dominio` ou `https://dominio/`. */
  @Column({ length: 255 })
  property: string;

  /** AES-256-GCM. Nunca devolver este campo na API. */
  @Column({ type: 'text' })
  credentialsCipher: string;

  @Column({ type: 'int', nullable: true })
  updatedByUserId: number | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
