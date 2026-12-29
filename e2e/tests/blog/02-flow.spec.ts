import { expect, test, type Page } from '@playwright/test'
import { API, RUN, sleep } from '../helpers'
import { PNG_1PX } from '../fixtures'
import { apiLogin, blogApi, ghostUrl, newPost, openBlog, rowAction, storedPost } from './helpers'

function futureLocal() {
  const when = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T09:30`
}

async function article(page: Page, title: string) {
  const row = page.getByRole('article', { name: title, exact: true })
  await expect(row).toBeVisible()
  return row
}

test.describe('Gestão do blog no Ghost', () => {
  test('salva a conexão sem devolver a chave', async ({ page }) => {
    const key = process.env.GHOST_ADMIN_API_KEY
    expect(key, 'GHOST_ADMIN_API_KEY da integração de teste').toBeTruthy()
    await openBlog(page)
    await expect(page.getByText(/Conectado/)).toBeVisible()
    await page.getByRole('button', { name: 'Conexão' }).click()
    await page.getByLabel('URL do Ghost').fill(ghostUrl())
    await page.getByLabel('Admin API key').fill(key!)
    await page.getByRole('button', { name: 'Testar conexão' }).click()
    await expect(page.getByRole('status').filter({ hasText: /Conectado a / })).toBeVisible()
    await page.getByRole('button', { name: 'Salvar conexão' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Conexão salva.' })).toBeVisible()
    const token = await apiLogin()
    const saved = await blogApi(token, 'GET', '/connection')
    expect(saved.status).toBe(200)
    expect(saved.data.source).toBe('saved')
    expect(saved.data.connected).toBe(true)
    expect(JSON.stringify(saved.data)).not.toContain(key!.split(':')[1])
  })

  test('cria, publica, despublica, agenda, duplica e exclui', async ({ page }) => {
    const title = `Safra de primavera ${RUN}`
    const tag = `Colheita ${RUN}`
    await openBlog(page)

    await page.getByRole('button', { name: 'Tags', exact: true }).click()
    await page.getByRole('button', { name: 'Nova tag' }).click()
    await page.getByLabel('Nome da tag').fill(tag)
    await page.getByRole('button', { name: 'Criar tag' }).click()
    await expect(page.getByRole('article', { name: tag })).toBeVisible()
    await page.getByRole('button', { name: 'Posts', exact: true }).click()

    const post = await newPost(page)
    await post.title.fill(title)
    await post.text.click()
    await page.keyboard.type('Texto da colheita cooperativa com palavras suficientes para a contagem.')
    await page.keyboard.press('Enter')
    await page.getByLabel('Estilo do texto').selectOption({ label: 'Título' })
    await page.keyboard.type('Um subtítulo')
    await page.getByLabel('Enviar imagem do conteúdo').setInputFiles({ name: 'ponto.png', mimeType: 'image/png', buffer: PNG_1PX })
    await expect(page.locator('.blog-editor .blog-figure img')).toBeVisible()
    await expect(page.locator('.blog-count')).toContainText('palavra')
    await post.excerpt.fill('Resumo da safra de teste')

    await post.settings.getByLabel('Endereço do post').fill(`safra-${RUN}`)
    await post.settings.getByRole('combobox', { name: 'Tags' }).fill(tag)
    await post.settings.getByRole('option', { name: tag, exact: true }).click()
    await post.settings.getByLabel('Destacar no site').check()
    await post.settings.getByText('Mudar o que aparece no Google').click()
    await post.settings.getByLabel('Título no Google').fill('Safra SEO')
    await post.settings.getByLabel('Descrição no Google').fill('Descrição SEO da safra')
    await expect(post.settings.getByRole('group', { name: 'Prévia no Google' })).toContainText('Safra SEO | RedeCoop RS')
    await post.settings.getByText('Mudar o que aparece no WhatsApp e no Facebook').click()
    await post.settings.getByLabel('Título nas redes').fill('OG Safra')
    await post.settings.getByLabel('Descrição nas redes').fill('OG descrição')
    await post.settings.getByText('Mudar o que aparece no X').click()
    await post.settings.getByLabel('Título no X').fill('Twitter Safra')
    await post.settings.getByText('Avançado').click()
    await post.settings.getByLabel('Quem pode ver').selectOption('members')
    await post.settings.getByLabel('URL canônica').fill(`https://example.com/safra-${RUN}`)

    await post.button('Pré-visualizar').click()
    await expect(page.frameLocator('iframe[title="Pré-visualização"]').getByText(/Texto da colheita/)).toBeVisible()
    await page.getByRole('button', { name: 'Fechar pré-visualização' }).click()

    // Ninguém clicou em salvar.
    await post.saved()
    expect(await storedPost(title)).toMatchObject({
      status: 'draft',
      slug: `safra-${RUN}`,
      customExcerpt: 'Resumo da safra de teste',
      featured: true,
      visibility: 'members',
      metaTitle: 'Safra SEO',
      metaDescription: 'Descrição SEO da safra',
      ogTitle: 'OG Safra',
      ogDescription: 'OG descrição',
      twitterTitle: 'Twitter Safra',
      canonicalUrl: `https://example.com/safra-${RUN}`,
      tags: [{ name: tag }],
    })

    await post.back()
    await page.getByLabel('Buscar no blog').fill(title)
    await page.getByLabel('Status').selectOption('draft')
    const row = await article(page, title)
    await expect(row.getByText('Rascunho')).toBeVisible()
    await page.getByLabel('Status').selectOption('all')
    await rowAction(page, title, 'Publicar agora')
    await expect(row.getByText('Publicado', { exact: true })).toBeVisible()
    await rowAction(page, title, 'Despublicar')
    await page.getByRole('button', { name: 'Despublicar', exact: true }).click()
    await expect(row.getByText('Rascunho')).toBeVisible()

    await row.getByRole('button', { name: title }).click()
    await expect(post.title).toHaveValue(title)
    await post.button('Publicar').click()
    await page.getByRole('radio', { name: /Agendar/ }).check()
    await page.getByLabel('Dia e hora').fill(futureLocal())
    await page.getByRole('button', { name: /^Agendar para/ }).click()
    await expect(page.getByRole('heading', { name: 'Agendado!' })).toBeVisible()
    await page.getByRole('button', { name: 'Continuar no editor' }).click()
    await expect(post.status).toHaveText('Agendado')
    expect((await storedPost(title)).status).toBe('scheduled')

    await post.settings.getByRole('button', { name: 'Duplicar' }).click()
    await expect(post.title).toHaveValue(/cópia|copy/i)
    await expect(post.status).toHaveText('Rascunho')
    await post.settings.getByRole('button', { name: 'Excluir' }).click()
    await page.getByRole('button', { name: 'Excluir', exact: true }).last().click()
    await expect(post.screen).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Posts' })).toBeVisible()

    const pageTitle = `Página institucional ${RUN}`
    await page.getByRole('button', { name: 'Páginas', exact: true }).click()
    await page.getByRole('button', { name: 'Nova página' }).first().click()
    await post.title.fill(pageTitle)
    await post.text.click()
    await page.keyboard.type('Conteúdo da página.')
    await post.saved()
    await post.back()
    await page.getByLabel('Buscar no blog').fill(pageTitle)
    await expect(await article(page, pageTitle)).toBeVisible()

    await page.getByLabel('Selecionar todos').check()
    await page.getByRole('toolbar', { name: 'Ações em massa' }).getByRole('button', { name: 'Excluir' }).click()
    await page.getByRole('button', { name: 'Excluir', exact: true }).last().click()
    await expect(page.getByRole('article', { name: pageTitle })).toHaveCount(0)
  })

  test('conflito de updated_at volta 409', async () => {
    const token = await apiLogin()
    const created = await blogApi<any>(token, 'POST', '/posts', {
      resource: 'post',
      title: `Conflito ${RUN}`,
      html: '<p>versão inicial</p>',
      status: 'draft',
    })
    expect(created.status).toBeLessThan(300)
    const id = created.data.id as string
    const updatedAt = created.data.updatedAt as string
    await sleep(1500)
    const first = await blogApi(token, 'PUT', `/posts/${id}`, { resource: 'post', title: 'Conflito A', html: '<p>b</p>', updatedAt })
    expect(first.status).toBeLessThan(300)
    const second = await blogApi(token, 'PUT', `/posts/${id}`, { resource: 'post', title: 'Conflito B', updatedAt })
    expect(second.status).toBe(409)
    await blogApi(token, 'DELETE', `/posts/${id}?resource=post`)
  })

  test('upload de imagem pela API', async () => {
    const token = await apiLogin()
    const body = new FormData()
    body.append('file', new Blob([PNG_1PX], { type: 'image/png' }), 'ponto.png')
    const response = await fetch(`${API}/root/blog/images`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body,
    })
    expect(response.status).toBeLessThan(300)
    const json = (await response.json()) as { data: { url: string } }
    expect(json.data.url).toContain('/content/images/')
  })
})

test.describe('celular', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('escreve e publica na tela estreita', async ({ page }) => {
    const title = `Post no celular ${RUN}`
    await openBlog(page)
    const post = await newPost(page)
    await post.title.fill(title)
    await post.text.click()
    // Só digitar, sem tocar na barra de formatação: o texto precisa chegar ao Ghost.
    await page.keyboard.type('Escrito no celular.')
    await post.saved()
    expect((await storedPost(title)).html).toContain('Escrito no celular.')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'sem rolagem lateral').toBe(true)

    // As configurações abrem por cima do texto e fecham de volta.
    await post.button('Configurações').click()
    await expect(post.settings.getByLabel('Endereço do post')).toBeVisible()
    await post.settings.getByRole('button', { name: 'Fechar configurações' }).click()

    await post.button('Publicar').click()
    await page.getByRole('button', { name: 'Publicar agora', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Publicado!' })).toBeVisible()
    await page.getByRole('button', { name: 'Continuar no editor' }).click()
    await expect(post.status).toHaveText('Publicado')
    await post.button('Despublicar').click()
    await page.getByRole('button', { name: 'Despublicar', exact: true }).last().click()
    await expect(post.status).toHaveText('Rascunho')
  })
})
