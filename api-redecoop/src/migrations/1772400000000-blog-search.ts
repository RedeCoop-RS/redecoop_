import { MigrationInterface, QueryRunner } from 'typeorm';

export class BlogSearch1772400000000 implements MigrationInterface {
  name = 'BlogSearch1772400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('blog_search_notice'))) {
      await queryRunner.query(`
        CREATE TABLE \`blog_search_notice\` (
          \`post_id\` varchar(24) NOT NULL,
          \`slug\` varchar(191) NOT NULL,
          \`version\` varchar(40) NOT NULL,
          \`noticed_at\` datetime NULL,
          \`live_at\` datetime NULL,
          \`channels\` text NOT NULL,
          \`attempts\` int NOT NULL DEFAULT 0,
          \`indexed_at\` datetime NULL,
          \`inspected_at\` datetime NULL,
          \`crawled_at\` datetime NULL,
          \`coverage\` varchar(160) NULL,
          \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`post_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
    }
    if (!(await queryRunner.hasTable('google_connection'))) {
      await queryRunner.query(`
        CREATE TABLE \`google_connection\` (
          \`id\` int NOT NULL AUTO_INCREMENT,
          \`account\` varchar(255) NOT NULL,
          \`property\` varchar(255) NOT NULL,
          \`credentials_cipher\` text NOT NULL,
          \`updated_by_user_id\` int NULL,
          \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['google_connection', 'blog_search_notice']) {
      if (await queryRunner.hasTable(table)) await queryRunner.query(`DROP TABLE \`${table}\``);
    }
  }
}
