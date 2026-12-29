# Blog no painel (Ghost)

O super administrador gerencia o blog da RedeCoop em `/admin/blog`. O Ghost continua sendo o CMS: o painel cria, edita, publica, despublica, agenda, duplica e apaga posts e páginas pela **Admin API**. O navegador nunca recebe a Admin API key.

Cooperativa, motorista e visitante recebem 403. Sem sessão, a API responde 401.

## Variáveis

| Variável | Obrigatória | Função |
| --- | --- | --- |
| `GHOST_ADMIN_URL` | Para usar o Ghost sem preencher o painel | Origem do site, por exemplo `https://blog.redecooprs.com.br`. Sem barra no final e sem `/ghost`. |
| `GHOST_ADMIN_API_KEY` | Idem | Chave `id:secret` da Custom Integration. |
| `GHOST_ENCRYPTION_KEY` | Só para gravar a chave pelo painel | Segredo AES-256-GCM, mínimo de 16 caracteres. Se omitida, vale `MAILBOX_ENCRYPTION_KEY`. |
| `GHOST_API_VERSION` | Não | `Accept-Version` enviado ao Ghost. Padrão `v6.0` (o Ghost 5 ainda aceita). |
| `GHOST_TIMEOUT_MS` | Não | Timeout de cada request. Padrão `20000`. |
| `WEBSITE_URL` | Para avisar os buscadores | Endereço público do site, `https://redecooprs.com.br` em produção. Com endereço local ou sem `https`, nenhum aviso sai. |
| `BLOG_SEARCH_NOTIFY` | Não | `0` desliga os avisos automáticos. |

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

1. Rode as migrations: `npm run migration:run` (tabelas `ghost_connection`, `blog_search_notice` e `google_connection`).
2. Entre como `ADMIN` e abra **Blog** (também há um atalho no topo, ao lado do e-mail).
3. Em **Conexão**, cole a URL e a Admin API key. **Testar conexão** chama o Ghost sem gravar. **Salvar conexão** só grava depois que o Ghost responde. A chave é cifrada; a API devolve no máximo `••••` e os 4 últimos caracteres.
4. **Remover conexão salva** apaga a linha do banco. Se `GHOST_ADMIN_URL` e `GHOST_ADMIN_API_KEY` existirem, o blog continua funcionando por elas.

## Como se usa

**Lista** (`/admin/blog`): abas Posts, Páginas e Tags; busca, filtro por situação e tag, ordenação; o menu **⋯** de cada linha tem Publicar agora, Despublicar, Destacar no site, Duplicar e Excluir; marcando vários posts, as ações valem para todos. Embaixo de cada post publicado aparece se o Google já foi avisado.

**Escrever**: a tela ocupa tudo, como no Ghost.

- Capa, título e resumo em cima; o texto embaixo. **Enter** no título desce para o texto.
- Digitar **/** numa linha vazia, ou o botão **+ Inserir**, abre o menu com imagem, vídeo, botão, caixa de destaque, tabela, linha divisória, títulos, listas, citação e código. Foto também entra arrastando ou colando; link do YouTube colado numa linha vazia vira vídeo.
- Texto colado do Word, do Google Docs ou de outra página chega sem a formatação de lá. As fotos do Word não vêm junto (o navegador não as entrega) e o painel avisa.
- Foto grande de celular é reduzida no navegador antes de subir.
- **Rascunho salva sozinho.** Post publicado ou agendado só muda no site com **Atualizar**.
- **Publicar** pergunta quando (agora ou em dia e hora marcados), mostra como o post fica no Google e o que falta melhorar. Depois acompanha na tela: página no ar, mapa do site, Google e Bing avisados.
- **Configurações** (ao lado): endereço, data, tags, destaque, prévia no Google, textos para Google, WhatsApp/Facebook e X, e em Avançado visibilidade, autor e URL canônica. O endereço segue o título até o post ser publicado ou alguém escrever outro.
- Se a internet cair, a sessão expirar ou a aba fechar, o texto fica guardado neste navegador e o painel oferece **Recuperar** quando o post é aberto de novo.

**O que é do Ghost continua do Ghost.** O Ghost 5 e 6 guardam o corpo em Lexical. O painel só manda HTML (`source=html`) quando o texto muda: salvar título, SEO, tags ou situação não reconverte nada. Quando o texto muda, os cartões que o painel não edita (galeria, link em destaque, pergunta e resposta, áudio, arquivo, produto, HTML…) aparecem como um bloco fechado, vão lacrados para a API e voltam iguais, inclusive com script (tuíte incorporado, mapa). HTML novo passa por filtro e perde script.

Outros limites: tags e autores são lidos página a página (o Ghost 6 tirou o `?limit=all`), e não há alinhamento de texto (o Ghost 6 descarta `text-align`).

## Publicou: o que acontece até o Google

O site (`website-redecoop`) mostra os posts em `/blog/:slug`. Quando um post entra no ar, pelo botão ou na hora agendada:

1. **Página, mapa do site e feed.** Em até 1 minuto, `https://redecooprs.com.br/blog/<slug>` responde **200** com título, descrição, canônica, Open Graph e JSON-LD (`BlogPosting`) no HTML, e o post entra em `/sitemap.xml` (com `lastmod`) e em `/blog/feed.xml`. Quem faz isso é o `website-redecoop/scripts/blog-live.mjs`, ao lado do nginx no container do site. Sem ele, um post publicado depois do build respondia 404 até o próximo deploy.
2. **A API confere** (`src/blog/search`). Abre a página, o feed e o mapa como um buscador faria. Só avisa quando os três já mostram a versão nova: avisar antes faria o Google encontrar 404.
3. **Os avisos saem:**
   - Google: WebSub (`pubsubhubbub.appspot.com`), com o feed do blog. Com o Search Console conectado, o mapa do site também é entregue pela API oficial.
   - Bing, Yandex e outros: IndexNow, com a chave pública em `website-redecoop/public/<chave>.txt`.
4. **O painel mostra** cada passo no post. Com o Search Console conectado, mostra também quando a página aparece nos resultados.

Edição de post publicado avisa de novo, no máximo uma vez a cada 10 minutos. Se um buscador falhar, a API tenta outra vez sozinha. Só entram posts com visibilidade **Público** e sem URL canônica de outro site.

**Uma vez só, no [Search Console](https://search.google.com/search-console):** verifique o domínio `redecooprs.com.br` e envie `https://redecooprs.com.br/sitemap.xml` em **Sitemaps**. O `robots.txt` já aponta para ele.

**Opcional, em Blog → Conexão → Conectar o Search Console:** entrega o mapa do site direto ao Google a cada post e mostra quando ele aparece nos resultados.

1. No Google Cloud, crie um projeto e ative a [Google Search Console API](https://console.cloud.google.com/apis/library/searchconsole.googleapis.com).
2. Crie uma conta de serviço e baixe uma chave JSON.
3. No Search Console, em **Usuários e permissões**, adicione o e-mail da conta com permissão **Total**.
4. Escolha o arquivo JSON na tela Conexão. Ele fica cifrado no banco, com a mesma chave do Ghost.

**Pedir indexação no Google**, no post, abre a Inspeção de URL do Search Console já com o endereço. Vale para os posts mais importantes: o Google limita os pedidos por dia. Se a propriedade for de prefixo de URL (e não de domínio), defina no build do painel `VITE_SEARCH_CONSOLE_PROPERTY=https://redecooprs.com.br/`.

O que não existe: o Google não oferece um jeito de indexar um post de blog na hora. O aviso sai na hora; [quando mostrar é decisão dele](https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl), de alguns dias a algumas semanas. O antigo "ping" de sitemap foi [desligado em 2023](https://developers.google.com/search/blog/2023/06/sitemaps-lastmod-ping), e a Indexing API [só aceita vagas de emprego e transmissões ao vivo](https://developers.google.com/search/apis/indexing-api/v3/using-api).

Regras que o site aplica:

- Só posts com visibilidade **Público** entram no sitemap e são indexados. O site não tem área de membros.
- Se o post tiver **URL canônica** (texto publicado antes em outro site), a página aponta para ela e o post sai do sitemap.
- Os textos próprios para Google, WhatsApp/Facebook e X valem no HTML do site; vazios usam título, resumo e capa.
- **Destacar no site** coloca o post primeiro na página inicial.
- Páginas do Ghost não aparecem no site; a aba Páginas diz isso.

Variáveis do blog ao vivo (todas opcionais; os padrões são os mesmos do build): `VITE_GHOST_URL`, `VITE_GHOST_API_KEY`, `VITE_SITE_URL`, `WEBSITE_DIST` (`/var/www/website` na imagem), `BLOG_LIVE_PORT` (4010), `BLOG_LIVE_TTL_SECONDS` (15) e `BLOG_LIVE=0` para desligar. Se ele cair ou o Ghost não responder, o nginx serve os arquivos gerados no build, como antes.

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

Para ver os avisos saindo sem mandar nada para a internet, suba o Google e o Bing de mentira e aponte a API para eles:

```bash
node e2e/scripts/fake-search.mjs      # ouve em 127.0.0.1:4999; GET /log mostra o que chegou
WEBSITE_URL=http://127.0.0.1:8088 BLOG_SEARCH_TEST_ORIGIN=http://127.0.0.1:4999 npm run start:dev   # em api-redecoop
```

## Conflito de versão

Toda alteração manda o `updated_at` que o Ghost devolveu. Se alguém (ou outro autosave) mudou o post nesse meio tempo, o Ghost responde 409. A API traduz isso para uma mensagem em português e **não** sobrescreve. No editor aparece o aviso “alterado em outro lugar”, com **Carregar versão mais nova**, que troca o texto daqui pela versão atual.

Um 401 do Ghost (chave recusada) vira erro 400 da nossa API. Assim o painel não trata o problema como sessão expirada.

## Testes

```bash
cd api-redecoop && npx jest src/blog
```

O workflow `.github/workflows/blog.yml` sobe `ghost:5-alpine` e `ghost:6-alpine` (matriz) com SQLite (`NODE_ENV=development`, exigência do Ghost para não usar MySQL), desliga a verificação de dispositivo por e-mail (`security__staffDeviceVerification=false`, senão o login do teste quebra sem SMTP) e roda o Playwright em `e2e/tests/blog`. O script `e2e/scripts/ghost-setup.mjs` completa o setup do owner e cria a Custom Integration. Sobem também o site como em produção (nginx + `blog-live.mjs`) e os buscadores de mentira, para testar o caminho inteiro: publicar, página com SEO, mapa do site, avisos, despublicar e post agendado entrando sozinho. A suíte inclui um post Lexical rico (callout, código, bookmark, HTML, markdown, pergunta e resposta) e confirma que nem salvar o título nem mexer no texto destrói esses cartões. A suíte de e-mail ignora esses testes; a do blog não sobe o servidor de e-mail.
