import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BlogController } from './blog.controller';
import { BlogService } from './blog.service';
import { BlogCryptoService } from './crypto/blog-crypto.service';
import { BlogSearchNotice } from './entities/blog-search-notice.entity';
import { GhostConnection } from './entities/ghost-connection.entity';
import { GoogleConnection } from './entities/google-connection.entity';
import { GhostAdminClient } from './ghost/ghost-admin.client';
import { BlogSearchService } from './search/blog-search.service';
import { GoogleSearchConsoleService } from './search/google-search-console.service';
import { SearchEnginesClient } from './search/search-engines.client';
import { BlogSuperAdminGuard } from './security/blog-super-admin.guard';

@Module({
  imports: [TypeOrmModule.forFeature([GhostConnection, BlogSearchNotice, GoogleConnection])],
  controllers: [BlogController],
  providers: [
    BlogCryptoService,
    GhostAdminClient,
    BlogService,
    SearchEnginesClient,
    GoogleSearchConsoleService,
    BlogSearchService,
    BlogSuperAdminGuard,
  ],
})
export class BlogModule {}
