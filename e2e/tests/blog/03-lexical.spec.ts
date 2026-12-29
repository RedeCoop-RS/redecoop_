import { expect, test } from '@playwright/test'
import { RUN } from '../helpers'
import { apiLogin, blogApi, openBlog, writer } from './helpers'
import { ghostAdmin, lexicalTypes, seedLexicalPost } from './ghost-direct'

/** HTML do Ghost sem o que não muda a página: comentários de cartão e espaço entre as tags. */
function visible(html: string) {
  return html.replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').replace(/> </g, '><').trim()
}

test.describe('Lexical do Ghost', () => {
  test('abre e salva um post rico sem perder cartões nativos', async ({ page }) => {
    const title = `Lexical rico ${RUN}`
    const seeded = await seedLexicalPost(title)
    const before = lexicalTypes(seeded.lexical)
    expect(before).toEqual(expect.arrayContaining([
      'callout',
      'codeblock',
      'bookmark',
      'html',
      'markdown',
      'toggle',
      'horizontalrule',
    ]))

    await openBlog(page)
    await page.getByLabel('Buscar no blog').fill(title)
    await page.getByRole('article', { name: title }).getByRole('button', { name: title }).click()
    const screen = writer(page)
    await expect(screen.title).toHaveValue(title)
    await screen.title.fill(`${title} (meta)`)
    await screen.excerpt.fill('Resumo sem tocar no corpo Lexical')
    await screen.saved()

    const stored = await ghostAdmin<any>('GET', `posts/${seeded.id}/`, undefined, {
      formats: 'html,plaintext,lexical',
    })
    expect(stored.status).toBeLessThan(300)
    const post = stored.data?.posts?.[0]
    expect(post.title).toBe(`${title} (meta)`)
    expect(post.custom_excerpt).toBe('Resumo sem tocar no corpo Lexical')
    const after = lexicalTypes(post.lexical)
    for (const type of ['callout', 'codeblock', 'bookmark', 'html', 'markdown', 'toggle', 'horizontalrule']) {
      expect(after, `cartão ${type} deveria permanecer`).toContain(type)
    }
    expect(JSON.stringify(post.lexical)).toContain('Intercooperação na prática')
    expect(JSON.stringify(post.lexical)).toContain('const leite = true;')
    expect(JSON.stringify(post.lexical)).toContain('redecoop-html-card')

    const token = await apiLogin()
    const viaApi = await blogApi<any>(token, 'PUT', `/posts/${seeded.id}`, {
      resource: 'post',
      title: `${title} (api)`,
      updatedAt: post.updated_at,
    })
    expect(viaApi.status).toBeLessThan(300)
    const again = await ghostAdmin<any>('GET', `posts/${seeded.id}/`)
    expect(lexicalTypes(again.data?.posts?.[0]?.lexical)).toEqual(expect.arrayContaining(after))

    await blogApi(token, 'DELETE', `/posts/${seeded.id}?resource=post`)
  })

  test('mexer no texto pelo painel não estraga os cartões feitos no Ghost', async ({ page }) => {
    const title = `Lexical editado ${RUN}`
    const seeded = await seedLexicalPost(title)
    const before = visible((await ghostAdmin<any>('GET', `posts/${seeded.id}/`, undefined, { formats: 'html' })).data.posts[0].html)

    await openBlog(page)
    await page.goto(`/admin/blog?editar=${seeded.id}`)
    const screen = writer(page)
    await expect(screen.text).toContainText('Texto de abertura')
    await screen.text.getByText('Texto de abertura da intercooperação.').click()
    await page.keyboard.press('End')
    await page.keyboard.type(' Frase nova.')
    await screen.saved()

    const post = (await ghostAdmin<any>('GET', `posts/${seeded.id}/`, undefined, { formats: 'html,lexical' })).data.posts[0]
    const expected = before
      .replace('intercooperação.', 'intercooperação. Frase nova.')
      // Resposta de um parágrafo só: o Ghost tira o <p> ao ler de volta. Na página é a mesma coisa.
      .replace('<p>Resposta da FAQ cooperativa.</p>', 'Resposta da FAQ cooperativa.')
    expect(visible(post.html)).toBe(expected)
    expect(lexicalTypes(post.lexical)).toEqual(expect.arrayContaining(['callout', 'codeblock', 'bookmark', 'html', 'horizontalrule']))
    await blogApi(await apiLogin(), 'DELETE', `/posts/${seeded.id}?resource=post`)
  })

  test('desfazer ao abrir e digitar com um cartão selecionado não apagam nada', async ({ page }) => {
    const title = `Lexical protegido ${RUN}`
    const seeded = await seedLexicalPost(title)
    await openBlog(page)
    await page.goto(`/admin/blog?editar=${seeded.id}`)
    const screen = writer(page)
    await expect(screen.text).toContainText('Texto de abertura')
    await expect(screen.button('Desfazer')).toBeDisabled()

    await screen.text.getByText('Pergunta e resposta').click()
    await page.keyboard.type('Escrito embaixo do cartão.')
    await screen.saved()
    const post = (await ghostAdmin<any>('GET', `posts/${seeded.id}/`, undefined, { formats: 'html,lexical' })).data.posts[0]
    expect(post.html).toMatch(/kg-toggle-card[\s\S]*<p>Escrito embaixo do cartão\.<\/p>\s*$/)

    await screen.button('Desfazer').click()
    await expect(screen.text).not.toContainText('Escrito embaixo')
    await expect(screen.text).toContainText('Texto de abertura')
    await expect(screen.button('Desfazer')).toBeDisabled()
    await blogApi(await apiLogin(), 'DELETE', `/posts/${seeded.id}?resource=post`)
  })
})
