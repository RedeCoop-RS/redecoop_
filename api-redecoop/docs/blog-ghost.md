# Blog no painel (Ghost)

O super administrador gerencia o blog da RedeCoop em `/admin/blog`. O Ghost continua sendo o CMS: o painel cria, edita, publica, derruba, agenda, duplica e apaga posts e páginas pela **Admin API**. O navegador nunca recebe a Admin API key.

Cooperativa, motorista e visitante recebem 403. Sem sessão, a API responde 401.

## Variáveis

| Variável | Obrigatória | Função |
| --- | --- | --- |
| `GHOST_ADMIN_URL` | Para usar o Ghost sem preencher o painel | Origem do site, por exemplo `https://blog.redecooprs.com.br`. Sem barra no final e sem `/ghost`. |
| `GHOST_ADMIN_API_KEY` | Idem | Chave `id:secret` da Custom Integration. |
| `GHOST_ENCRYPTION_KEY` | Só para gravar a chave pelo painel | Segredo AES-256-GCM, mínimo de 16 caracteres. Se omitida, vale `MAILBOX_ENCRYPTION_KEY`. |
| `GHOST_API_VERSION` | Não | `Accept-Version` enviado ao Ghost. Padrão `v6.0` (o Ghost 5 ainda aceita). |
| `GHOST_TIMEOUT_MS` | Não | Timeout de cada request. Padrão `20000`. |

A URL salva no painel tem prioridade sobre `GHOST_ADMIN_URL`. A chave salva (cifrada) tem prioridade sobre `GHOST_ADMIN_API_KEY`. Dá para combinar: URL no banco e chave no ambiente, ou o contrário.

## Custom Integration no Ghost

1. Acesse o Ghost Admin com um usuário Owner ou Administrator: `https://seu-blog/ghost/`.
2. Abra **Settings** (ícone de engrenagem).
3. Procure **Integrations** (na busca das configurações, digite “integrations”).
4. Clique em **Add custom integration**.
5. Nome sugerido: `RedeCoop`. Confirme.
6. Na tela da integração, copie **Admin API key**. Ela tem a forma `64caracteresdeid:64caracteresdesegredo`, os dois lados em hexadecimal.
7. Não copie a **Content API key**. Ela só lê conteúdo público e não serve para publicar.
8. Copie também a **API URL** (a origem do site). É o valor de `GHOST_ADMIN_URL`.

Se a chave vazar, volte na mesma tela e gere outra. Atualize a variável ou o campo no painel.

## No painel

1. Rode a migration: `npm run migration:run` (tabela `ghost_connection`).
2. Entre como `ADMIN` e abra **Blog** (também há um atalho no topo, ao lado do e-mail).
3. Em **Conexão**, cole a URL e a Admin API key. **Testar conexão** chama o Ghost sem gravar. **Salvar conexão** só grava depois que o Ghost responde. A chave é cifrada; a API devolve no máximo `••••` e os 4 últimos caracteres.
4. **Remover conexão salva** apaga a linha do banco. Se `GHOST_ADMIN_URL` e `GHOST_ADMIN_API_KEY` existirem, o blog continua funcionando por elas.

## O que dá para fazer

- Posts e páginas: criar, editar, duplicar, excluir.
- **Subir** publica. Se a data de publicação estiver no futuro, o mesmo botão vira **Agendar** e o Ghost recebe `status: scheduled`.
- **Derrubar** volta o conteúdo para rascunho (pede confirmação, porque tira o post do site na hora).
- Em post já no ar, o botão principal vira **Salvar alterações** (a mudança vai direto para o site) e aparecem **Ver no site** e **Pedir indexação no Google**.
- Lista com busca (título, slug ou resumo), filtro por status, tag e autor, ordenação e paginação.
- Ações em massa: subir, derrubar, excluir.
- Tags: criar, renomear, excluir.
- Autores vindos dos usuários do Ghost.
- Resumo, slug, visibilidade (público, membros, pagantes), destaque, data, imagem de destaque.
- SEO: meta title, meta description, URL canônica, Open Graph e Twitter.
- Editor com títulos, listas, citação, código, link, imagem (enviada ao Ghost), vídeo (YouTube/Vimeo), callout, tabela, negrito, itálico, sublinhado e riscado. Não há alinhamento de texto: o Ghost 6 descarta `text-align` ao converter HTML para Lexical.
- **Prévia no Google** no painel lateral, com avisos de título longo, falta de resumo e de imagem.
- O Ghost 5 e 6 guardam o corpo em **Lexical**. O painel só manda HTML (`source=html`) quando o texto do editor muda; salvar título, SEO, tags ou status não reconverte o post e não perde callouts, galerias, bookmarks e outros cartões.
- Tags e autores são listados página a página (Ghost 6 removeu `?limit=all`, teto 100).
- Rascunho com autosave. Contagem de palavras e tempo de leitura. Pré-visualização local do HTML.
- O painel é em português e a barra de ações permanece acessível no celular.

## SEO: do botão Subir ao Google

O site (`website-redecoop`) mostra os posts em `/blog/:slug`. Quando o post sobe no painel:

1. Em até 1 minuto, `https://redecooprs.com.br/blog/<slug>` responde **200** com título, descrição, canônica, Open Graph e JSON-LD (`BlogPosting`) no HTML. Quem faz isso é o `website-redecoop/scripts/blog-live.mjs`, que roda ao lado do nginx no container do site e lê a Content API do Ghost. Sem ele, um post publicado depois do build respondia 404 até o próximo deploy.
2. No mesmo minuto, o post entra em `https://redecooprs.com.br/sitemap.xml` com `lastmod` igual ao `updated_at` do Ghost. É por esse sitemap que o Google descobre posts novos e editados.
3. **Pedir indexação no Google** abre a Inspeção de URL do Search Console já com o endereço do post. Lá, clique em **Solicitar indexação**. Use para os posts mais importantes: o Google limita quantos pedidos aceita por dia.

O que fazer uma vez só:

- No [Search Console](https://search.google.com/search-console), verifique o domínio `redecooprs.com.br` e envie `https://redecooprs.com.br/sitemap.xml` em **Sitemaps**. O `robots.txt` já aponta para ele.
- Se a propriedade do Search Console for de prefixo de URL (e não de domínio), defina no build do painel `VITE_SEARCH_CONSOLE_PROPERTY=https://redecooprs.com.br/`. O padrão é `sc-domain:redecooprs.com.br`.

O que não existe: o Google não oferece um jeito de indexar um post de blog na hora. O antigo "ping" de sitemap foi desligado em 2023, e a Indexing API só aceita vagas de emprego e transmissões ao vivo. Sitemap com `lastmod` correto, links internos (a página `/blog` lista todos os posts no HTML) e a Inspeção de URL são o caminho oficial.

Regras que o site aplica:

- Só posts com visibilidade **Público** entram no sitemap e são indexados. O site não tem área de membros.
- Se o post tiver **URL canônica** (texto publicado antes em outro site), a página aponta para ela e o post sai do sitemap.
- **Título para o Google**, **Descrição para o Google**, Open Graph e Twitter do painel valem no HTML do site; vazios usam título, resumo e imagem de destaque.
- **Destaque** coloca o post primeiro na página inicial do site.
- Páginas do Ghost não aparecem no site.

Variáveis do blog ao vivo (todas opcionais; os padrões são os mesmos do build): `VITE_GHOST_URL`, `VITE_GHOST_API_KEY`, `VITE_SITE_URL`, `WEBSITE_DIST` (`/var/www/website` na imagem), `BLOG_LIVE_PORT` (4010), `BLOG_LIVE_TTL_SECONDS` (60) e `BLOG_LIVE=0` para desligar. Se ele cair ou o Ghost não responder, o nginx serve os arquivos gerados no build, como antes.

### Testar localmente

Com o Ghost local (veja **Testes**) e a Content API key da integração:

```bash
cd website-redecoop
export VITE_GHOST_URL=http://127.0.0.1:2368 VITE_GHOST_API_KEY=<content key> VITE_SITE_URL=http://127.0.0.1:8088
npm run build
node scripts/blog-live.mjs            # ouve em 127.0.0.1:4010
# em outro terminal, o nginx da imagem com a config do site:
sed 's/listen 80;/listen 8088;/' ../docker/nginx/website.conf > /tmp/website.conf
docker run --rm --network host -v "$PWD/dist:/var/www/website:ro" -v /tmp/website.conf:/etc/nginx/site.conf:ro \
  nginx:alpine nginx -g 'daemon off;' -c /etc/nginx/site.conf
```

Publique um post no painel e abra `http://127.0.0.1:8088/blog/<slug>` e `http://127.0.0.1:8088/sitemap.xml`. O `npm run dev` do Vite não serve: ele responde qualquer rota com a SPA e não mostra o problema do 404.

## Conflito de versão

Toda alteração manda o `updated_at` que o Ghost devolveu. Se alguém (ou outro autosave) mudou o post nesse meio tempo, o Ghost responde 409. A API traduz isso para uma mensagem em português e **não** sobrescreve. No editor aparece o aviso **Recarregar**, que busca a versão atual e descarta o texto local que ainda não foi aceito.

Um 401 do Ghost (chave recusada) vira erro 400 da nossa API. Assim o painel não trata o problema como sessão expirada.

## Testes

```bash
cd api-redecoop && npx jest src/blog
```

O workflow `.github/workflows/blog.yml` sobe `ghost:5-alpine` e `ghost:6-alpine` (matriz) com SQLite (`NODE_ENV=development`, exigência do Ghost para não usar MySQL), desliga a verificação de dispositivo por e-mail (`security__staffDeviceVerification=false`, senão o login do teste quebra sem SMTP) e roda o Playwright em `e2e/tests/blog`. O script `e2e/scripts/ghost-setup.mjs` completa o setup do owner e cria a Custom Integration. A suíte inclui um post Lexical rico (callout, código, bookmark, HTML, markdown) e confirma que salvar só o título não destrói esses cartões. A suíte de e-mail ignora esses testes; a do blog não sobe o servidor de e-mail.
