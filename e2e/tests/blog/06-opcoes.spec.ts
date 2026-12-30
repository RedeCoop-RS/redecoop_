import { expect, test, type Page } from '@playwright/test'
import { RUN } from '../helpers'
import { apiLogin, blogApi, openBlog, rowAction, writer } from './helpers'

// As opções da lista, das tags e do post que os outros testes não passam:
// busca, filtros, ordem, menu de cada linha, ações em massa, tags, páginas e Google.

const SITE = (process.env.WEBSITE_URL || 'http://localhost:5173').replace(/\/+$/, '')

interface Made {
  id: string
  slug: string
  updatedAt: string
}

async function make(title: string, extra: Record<string, unknown> = {}): Promise<Made> {
  const created = await blogApi(await apiLogin(), 'POST', '/posts', {
    resource: 'post',
    title,
    html: `<p>Texto de ${title}.</p>`,
    ...extra,
  })
  expect(created.status, `criar “${title}”`).toBeLessThan(300)
  return created.data
}

function row(page: Page, title: string) {
  return page.getByRole('article', { name: title, exact: true })
}

async function search(page: Page, text: string) {
  await page.getByLabel('Buscar no blog').fill(text)
}

async function names(page: Page) {
  return page.locator('.blog-card[aria-label="Posts"] article.blog-row').evaluateAll((rows) => rows.map((item) => item.getAttribute('aria-label')))
}

test.describe('Opções do blog', () => {
  // Código só destes posts: os outros testes também usam o RUN no título.
  const KEY = `opc${RUN}`
  const alfa = `Alfa ${KEY}`
  const beta = `Beta ${KEY}`
  const gama = `Gama ${KEY}`
  const tagName = `Feira ${KEY}`
  let tagId = ''
  let betaPost: Made

  test.beforeAll(async () => {
    const token = await apiLogin()
    const tag = await blogApi(token, 'POST', '/tags', { name: tagName })
    expect(tag.status).toBeLessThan(300)
    tagId = tag.data.id
    await make(alfa)
    betaPost = await make(beta, { status: 'published', tagIds: [tagId] })
    const later = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString()
    await make(gama, { status: 'scheduled', publishedAt: later })
  })

  test('busca, filtro de situação e de tag, ordem e limpar filtros', async ({ page }) => {
    await openBlog(page)

    await search(page, KEY)
    await expect(row(page, alfa)).toBeVisible()
    await expect(row(page, beta)).toBeVisible()
    await expect(row(page, gama)).toBeVisible()

    await search(page, beta)
    await expect(row(page, beta)).toBeVisible()
    await expect(row(page, alfa)).toHaveCount(0)

    await search(page, KEY)
    await page.getByLabel('Status').selectOption('draft')
    await expect(row(page, alfa)).toBeVisible()
    await expect(row(page, beta)).toHaveCount(0)
    await expect(row(page, gama)).toHaveCount(0)

    await page.getByLabel('Status').selectOption('published')
    await expect(row(page, beta)).toBeVisible()
    await expect(row(page, alfa)).toHaveCount(0)

    await page.getByLabel('Status').selectOption('scheduled')
    await expect(row(page, gama)).toBeVisible()
    await expect(row(page, gama).locator('.blog-status')).toHaveText('Agendado')
    await expect(row(page, beta)).toHaveCount(0)

    await page.getByLabel('Status').selectOption('all')
    await page.getByLabel('Filtrar por tag').selectOption({ label: tagName })
    await expect(row(page, beta)).toBeVisible()
    await expect(row(page, alfa)).toHaveCount(0)
    await expect(row(page, gama)).toHaveCount(0)

    await page.getByLabel('Filtrar por tag').selectOption('')
    await page.getByLabel('Ordenar').selectOption({ label: 'Título, de A a Z' })
    await expect(row(page, gama)).toBeVisible()
    await expect.poll(() => names(page)).toEqual([alfa, beta, gama])

    await search(page, `nada-existe-${KEY}`)
    await expect(page.getByText('Nada encontrado com esses filtros.')).toBeVisible()
    await page.getByRole('button', { name: 'Limpar filtros' }).click()
    await expect(page.getByLabel('Buscar no blog')).toHaveValue('')
    await expect(page.getByLabel('Ordenar')).toHaveValue('updated_at desc')
  })

  test('menu da linha: copiar link, ver no site e destacar', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await openBlog(page)
    await search(page, beta)
    await expect(row(page, beta)).toBeVisible()

    await rowAction(page, beta, 'Copiar link')
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${SITE}/blog/${betaPost.slug}`)

    const tab = page.waitForEvent('popup')
    await rowAction(page, beta, 'Ver no site')
    const site = await tab
    await expect(site).toHaveURL(`${SITE}/blog/${betaPost.slug}`)
    await expect(site.getByRole('heading', { level: 1, name: beta })).toBeVisible()
    await site.close()

    await rowAction(page, beta, 'Destacar no site')
    await expect(row(page, beta).getByLabel('Destacado')).toBeVisible()
    await rowAction(page, beta, 'Tirar destaque')
    await expect(row(page, beta).getByLabel('Destacado')).toHaveCount(0)

    // Rascunho não tem link no site: as duas opções nem aparecem.
    await search(page, alfa)
    await row(page, alfa).getByRole('button', { name: 'Mais ações' }).click()
    await expect(page.getByRole('menuitem', { name: 'Copiar link' })).toHaveCount(0)
    await expect(page.getByRole('menuitem', { name: 'Ver no site' })).toHaveCount(0)
    await page.keyboard.press('Escape')
  })

  test('pedir indexação e avisar de novo, no post publicado', async ({ page }) => {
    test.setTimeout(240_000)
    await openBlog(page)
    await page.goto(`/admin/blog?editar=${betaPost.id}`)
    const post = writer(page)
    await expect(post.title).toHaveValue(beta)
    if (!(await post.settings.isVisible())) await post.button('Configurações').click()
    const google = post.settings.getByRole('list', { name: 'Situação no Google' })
    await expect(google).toBeVisible({ timeout: 60_000 })

    const ask = post.settings.getByRole('link', { name: /Pedir indexação no Google/ })
    const href = await ask.getAttribute('href')
    expect(href).toContain('https://search.google.com/search-console/inspect')
    expect(decodeURIComponent(href!)).toContain(`${SITE}/blog/${betaPost.slug}`)

    // Logo depois de um aviso o botão espera 1 minuto (a API recusa antes disso) e volta sozinho.
    const again = post.settings.getByRole('button', { name: 'Avisar de novo' })
    await expect(again).toBeEnabled({ timeout: 150_000 })
    await again.click()
    await expect(page.getByText('Aviso enviado de novo.')).toBeVisible()
    await expect(again).toBeDisabled()
    await post.back()
  })

  test('ações em massa: publicar, despublicar e excluir', async ({ page }) => {
    await openBlog(page)
    await search(page, KEY)
    await expect(row(page, gama)).toBeVisible()

    await page.getByLabel(`Selecionar ${alfa}`).check()
    await page.getByLabel(`Selecionar ${gama}`).check()
    const bulk = page.getByRole('toolbar', { name: 'Ações em massa' })
    await expect(page.getByText('2 selecionados')).toBeVisible()
    await bulk.getByRole('button', { name: 'Publicar', exact: true }).click()
    await expect(row(page, alfa).locator('.blog-status')).toHaveText('Publicado')
    await expect(row(page, gama).locator('.blog-status')).toHaveText('Publicado')

    await page.getByLabel(`Selecionar ${alfa}`).check()
    await page.getByLabel(`Selecionar ${gama}`).check()
    await bulk.getByRole('button', { name: 'Despublicar', exact: true }).click()
    await page.getByRole('button', { name: 'Despublicar', exact: true }).last().click()
    await expect(row(page, alfa).locator('.blog-status')).toHaveText('Rascunho')
    await expect(row(page, gama).locator('.blog-status')).toHaveText('Rascunho')

    await page.getByLabel('Selecionar todos').check()
    await expect(page.getByText('3 selecionados')).toBeVisible()
    await bulk.getByRole('button', { name: 'Excluir', exact: true }).click()
    await page.getByRole('button', { name: 'Excluir', exact: true }).last().click()
    await expect(row(page, alfa)).toHaveCount(0)
    await expect(row(page, beta)).toHaveCount(0)
    await expect(row(page, gama)).toHaveCount(0)
  })

  test('tags: editar, ver os posts e excluir', async ({ page }) => {
    const tagged = await make(`Delta ${KEY}`, { tagIds: [tagId] })
    const renamed = `${tagName} editada`
    await openBlog(page)
    await page.getByRole('button', { name: 'Tags', exact: true }).click()

    await row(page, tagName).locator('.blog-row__main').click()
    await page.getByLabel('Nome da tag').fill(renamed)
    await page.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(row(page, renamed)).toBeVisible()

    await row(page, renamed).getByRole('button', { name: /^\d+ posts?$/ }).click()
    await expect(page.getByLabel('Filtrar por tag')).toHaveValue(/.+/)
    await expect(row(page, `Delta ${KEY}`)).toBeVisible()

    await page.getByRole('button', { name: 'Tags', exact: true }).click()
    await rowAction(page, renamed, 'Excluir')
    await page.getByRole('button', { name: 'Excluir', exact: true }).last().click()
    await expect(row(page, renamed)).toHaveCount(0)

    await blogApi(await apiLogin(), 'DELETE', `/posts/${tagged.id}?resource=post`)
  })

  test('páginas e o botão Ver site', async ({ page }) => {
    await openBlog(page)
    const site = page.getByRole('link', { name: /Ver site/ })
    await expect(site).toHaveAttribute('href', `${SITE}/blog`)
    expect((await page.request.get(`${SITE}/blog`)).status()).toBe(200)

    const title = `Página sobre ${KEY}`
    await page.getByRole('button', { name: 'Páginas', exact: true }).click()
    await expect(page.getByText(/o site da RedeCoop mostra só os posts/)).toBeVisible()
    await page.getByRole('button', { name: 'Nova página' }).click()
    const editor = writer(page)
    await editor.title.fill(title)
    await editor.text.click()
    await page.keyboard.type('Quem somos, em poucas palavras.')
    await editor.saved()
    await editor.back()
    await expect(page.getByRole('region', { name: 'Páginas' }).getByRole('article', { name: title, exact: true })).toBeVisible()

    await rowAction(page, title, 'Excluir')
    await page.getByRole('button', { name: 'Excluir', exact: true }).last().click()
    await expect(row(page, title)).toHaveCount(0)
  })
})
