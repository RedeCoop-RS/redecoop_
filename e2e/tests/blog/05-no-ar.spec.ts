import { expect, test } from '@playwright/test'
import { RUN, sleep } from '../helpers'
import { PNG_1PX } from '../fixtures'
import { apiLogin, blogApi, newPost, openBlog, removePost, rowAction, storedPost } from './helpers'

/** O site como vai para produção (nginx + blog ao vivo) e os buscadores de mentira (scripts/fake-search.mjs). */
const SITE = (process.env.WEBSITE_URL || 'http://localhost:5173').replace(/\/+$/, '')
const SEARCH = process.env.BLOG_SEARCH_TEST_ORIGIN || 'http://127.0.0.1:4999'

async function open(path: string) {
  const response = await fetch(`${SITE}${path}`)
  return { status: response.status, body: await response.text() }
}

/** O que chegou ao Google e ao Bing sobre esta página. */
async function noticed(url: string) {
  const log = (await (await fetch(`${SEARCH}/log`)).json()) as Array<Record<string, any>>
  return {
    google: log.some((entry) => entry.kind === 'hub' && entry.ok && entry.newest === url && entry.newestStatus === 200),
    bing: log.some((entry) => entry.kind === 'indexnow' && entry.ok && entry.pages.some(([page, status]: [string, number]) => page === url && status === 200)),
  }
}

test.describe.serial('Do painel até o Google', () => {
  const title = `Colheita da uva ${RUN}`
  const url = `${SITE}/blog/colheita-da-uva-${RUN}`
  const later = { id: '', at: 0, url: `${SITE}/blog/post-agendado-${RUN}` }

  test.beforeAll(async () => {
    // O Ghost só agenda com 2 minutos de folga; os outros testes correm enquanto isso.
    const token = await apiLogin()
    const made = await blogApi<any>(token, 'POST', '/posts', { resource: 'post', title: `Post agendado ${RUN}`, html: '<p>Entrou sozinho.</p>', status: 'draft' })
    later.at = Date.now() + 130_000
    const planned = await blogApi<any>(token, 'POST', `/posts/${made.data.id}/schedule`, { resource: 'post', updatedAt: made.data.updatedAt, publishedAt: new Date(later.at).toISOString() })
    expect(planned.data.status).toBe('scheduled')
    later.id = made.data.id
  })

  test.afterAll(async () => {
    if (later.id) await removePost(later.id)
  })

  test('publicar põe o post no site com SEO e avisa os buscadores', async ({ page }) => {
    await openBlog(page)
    const post = await newPost(page)
    await post.screen.getByLabel('Imagem de capa', { exact: true }).setInputFiles({ name: 'uva.png', mimeType: 'image/png', buffer: PNG_1PX })
    await post.screen.getByLabel('Descrição da capa').fill('Cachos de uva no parreiral')
    await post.title.fill(title)
    await post.excerpt.fill('A safra da uva começou nas cooperativas da serra.')
    await post.text.click()
    await page.keyboard.type('As cooperativas da serra abriram a colheita nesta semana.')
    await post.button('Publicar').click()
    await page.getByRole('button', { name: 'Publicar agora', exact: true }).click()

    const done = page.getByRole('dialog').filter({ hasText: 'Publicado!' })
    for (const step of ['Página no ar', 'No mapa do site e no feed que o Google lê', 'Google avisado', 'Bing e outros avisados']) {
      await expect(done.getByText(step)).toBeVisible({ timeout: 60_000 })
    }
    expect(await noticed(url)).toEqual({ google: true, bing: true })

    const tab = page.waitForEvent('popup')
    await done.getByRole('link', { name: 'Ver no site' }).click()
    const site = await tab
    await expect(site).toHaveURL(url)
    await expect(site.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(site.getByText('As cooperativas da serra abriram a colheita')).toBeVisible()

    // O que o Google lê, antes de qualquer JavaScript.
    const html = (await open(new URL(url).pathname)).body
    expect(html).toContain(`<title>${title} | RedeCoop RS</title>`)
    expect(html).toMatch(new RegExp(`<link[^>]*rel="canonical"[^>]*href="${url}"`))
    expect(html).toMatch(/<meta[^>]*name="description"[^>]*content="A safra da uva começou nas cooperativas da serra\."/)
    expect(html).toMatch(/<meta[^>]*property="og:image"[^>]*content="http/)
    expect(html).toContain('alt="Cachos de uva no parreiral"')
    expect(html).toContain('As cooperativas da serra abriram a colheita')
    expect(html).not.toMatch(/noindex/i)
    const data = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]).join('')
    expect(data).toMatch(/"@type":\s*"(BlogPosting|NewsArticle|Article)"/)
    expect(data).toContain(title)
    expect((await open('/sitemap.xml')).body).toContain(`<loc>${url}</loc>`)
    expect((await open('/blog/feed.xml')).body).toContain(`<id>${url}</id>`)
    expect((await open('/blog')).body).toContain(new URL(url).pathname)
  })

  test('mudar e despublicar chegam ao site', async ({ page }) => {
    await openBlog(page)
    const row = page.getByRole('article', { name: title, exact: true })
    await expect(row.getByText('Google avisado')).toBeVisible()
    const stored = await storedPost(title)
    await rowAction(page, title, 'Editar')
    const excerpt = page.getByRole('dialog', { name: 'Editor de post' }).getByRole('textbox', { name: 'Resumo', exact: true })
    await excerpt.fill('Resumo novo da colheita.')
    await page.getByRole('button', { name: 'Atualizar', exact: true }).click()
    await expect(page.getByText('Atualizado. Em menos de 1 minuto está no site.')).toBeVisible()
    await expect.poll(async () => (await open(new URL(url).pathname)).body.includes('Resumo novo da colheita.'), { timeout: 45_000 }).toBe(true)

    await page.getByRole('button', { name: 'Despublicar', exact: true }).click()
    await page.getByRole('button', { name: 'Despublicar', exact: true }).last().click()
    await expect.poll(async () => (await open(new URL(url).pathname)).status, { timeout: 45_000 }).toBe(404)
    await expect.poll(async () => (await open('/sitemap.xml')).body.includes(url), { timeout: 45_000 }).toBe(false)
    await removePost(stored.id)
  })

  test('post agendado entra no ar sozinho e avisa os buscadores', async ({ page }) => {
    test.setTimeout(280_000)
    if (Date.now() < later.at - 5_000) expect((await open(new URL(later.url).pathname)).status).toBe(404)
    await sleep(Math.max(0, later.at - Date.now()))
    await expect.poll(async () => (await open(new URL(later.url).pathname)).status, { timeout: 60_000 }).toBe(200)
    await expect.poll(() => noticed(later.url), { timeout: 120_000 }).toEqual({ google: true, bing: true })
    await openBlog(page)
    const row = page.getByRole('article', { name: `Post agendado ${RUN}`, exact: true })
    await expect(row.getByText('Publicado', { exact: true })).toBeVisible()
    await expect(row.getByText('Google avisado')).toBeVisible()
  })
})
