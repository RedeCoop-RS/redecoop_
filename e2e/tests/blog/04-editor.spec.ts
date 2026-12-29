import { expect, test, type Page } from '@playwright/test'
import { RUN } from '../helpers'
import { PNG_1PX } from '../fixtures'
import { apiLogin, blogApi, newPost, openBlog, removePost, storedPost, writer } from './helpers'

const FOTO = { name: 'feira.png', mimeType: 'image/png', buffer: PNG_1PX }

/** Colar de verdade (Ctrl+V) depende de permissão do navegador; o evento é o mesmo. */
async function paste(page: Page, data: Record<string, string>) {
  await page.getByRole('textbox', { name: 'Conteúdo' }).evaluate((element, items) => {
    const transfer = new DataTransfer()
    for (const [type, value] of Object.entries(items)) transfer.setData(type, value)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  }, data)
}

async function lastLine(page: Page) {
  await page.locator('.blog-prose > p').last().click()
}

test.describe('Escrever no painel', () => {
  test('monta um post completo com o menu / e vira cartões do Ghost', async ({ page }) => {
    const title = `Feira das cooperativas ${RUN}`
    await openBlog(page)
    const post = await newPost(page)
    await post.screen.getByLabel('Imagem de capa', { exact: true }).setInputFiles(FOTO)
    await post.screen.getByLabel('Descrição da capa').fill('Banca da feira')
    await post.title.fill(title)
    await page.keyboard.press('Enter')
    await expect(post.text).toBeFocused()
    await page.keyboard.type('A feira começa sexta. ')

    await page.keyboard.press('Control+k')
    await page.getByLabel('Endereço do link').fill('redecooprs.com.br/contato')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')

    await page.keyboard.type('/tit')
    await expect(page.getByRole('menuitem', { name: 'Título', exact: true })).toBeVisible()
    await page.keyboard.press('Enter')
    await page.keyboard.type('Programação')
    await page.keyboard.press('Enter')

    const chooser = page.waitForEvent('filechooser')
    await page.keyboard.type('/imagem')
    await page.keyboard.press('Enter')
    await (await chooser).setFiles(FOTO)
    await page.getByLabel('Descrição da foto').fill('Verduras na banca')
    await page.getByLabel('Legenda da foto').fill('Foto: Ana & Bruno')

    await lastLine(page)
    await paste(page, { 'text/plain': 'https://youtu.be/dQw4w9WgXcQ' })
    await expect(page.locator('.blog-video')).toBeVisible()

    await lastLine(page)
    await page.keyboard.type('/bot')
    await page.keyboard.press('Enter')
    await page.getByLabel('Texto do botão').fill('Quero participar')
    await page.getByLabel('Link do botão').fill('redecooprs.com.br/participar')

    await lastLine(page)
    await page.keyboard.type('/caixa')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Entrada gratuita')
    await page.getByRole('button', { name: 'Fundo amarelo' }).click()
    await page.keyboard.press('Enter')

    await page.keyboard.type('/tabela')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Dia')
    await page.keyboard.press('Tab')
    await page.keyboard.type('Hora')
    await page.getByRole('button', { name: 'Tirar linha' }).waitFor()

    await post.saved()
    const stored = await storedPost(title)
    expect(stored.featureImageAlt).toBe('Banca da feira')
    const html: string = stored.html
    expect(html).toMatch(/<h2[^>]*>Programação<\/h2>/)
    expect(html).toContain('href="https://redecooprs.com.br/contato"')
    expect(html, 'link do blog não pode levar nofollow').not.toContain('nofollow')
    expect(html).toMatch(/<figure class="kg-card kg-image-card[^>]*>.*alt="Verduras na banca".*Foto: Ana &amp; Bruno.*<\/figure>/)
    expect(html).toMatch(/<figure class="kg-card kg-embed-card[^>]*><iframe[^>]*youtube[^>]*dQw4w9WgXcQ/)
    expect(html).toMatch(/kg-button-card kg-align-center"><a href="https:\/\/redecooprs\.com\.br\/participar"[^>]*>Quero participar<\/a>/)
    expect(html).toMatch(/kg-callout-card-yellow.*Entrada gratuita/)
    expect(html).toMatch(/<table>.*Dia.*Hora.*<\/table>/s)

    // Fechar e abrir de novo mostra os mesmos blocos, sem criar mudança sozinho.
    await page.reload()
    await expect(post.title).toHaveValue(title)
    for (const block of ['.blog-figure', '.blog-video', '.blog-button-card', '.blog-callout--yellow', 'table']) {
      await expect(page.locator(`.blog-prose ${block}`)).toHaveCount(1)
    }
    await page.waitForTimeout(2500)
    expect((await storedPost(title)).updatedAt).toBe(stored.updatedAt)
    await removePost(stored.id)
  })

  test('texto colado do Word chega limpo', async ({ page }) => {
    const title = `Colado ${RUN}`
    await openBlog(page)
    const post = await newPost(page)
    await post.title.fill(title)
    await post.text.click()
    await paste(page, {
      'text/html': `<html><body><b style="font-weight:normal" id="docs-internal-guid-1"><h1 style="color:red">Assembleia</h1>
        <p class="MsoNormal" style="font-family:Calibri"><span style="color:#111">Pauta com <b>prioridades</b></span></p>
        <ul><li>Safra</li><li>Frete</li></ul><img src="file:///C:/foto.png"><script>alert(1)</script></b></body></html>`,
      'text/plain': 'Assembleia Pauta com prioridades',
    })
    await expect(page.getByText(/As fotos não vêm junto/)).toBeVisible()
    await post.saved()
    const stored = await storedPost(title)
    expect(stored.html).toMatch(/<h2[^>]*>Assembleia<\/h2>/)
    expect(stored.html).toContain('<strong>prioridades</strong>')
    expect(stored.html).toContain('<li>Safra</li>')
    expect(stored.html).not.toMatch(/style=|MsoNormal|file:|<script|<img/)
    await removePost(stored.id)
  })

  test('sair na hora não perde o que foi escrito', async ({ page }) => {
    const title = `Pressa ${RUN}`
    await openBlog(page)
    const post = await newPost(page)
    await post.title.fill(title)
    await post.text.click()
    await page.keyboard.type('Escrevi e saí.')
    await post.back()
    await expect(page.getByRole('article', { name: title })).toBeVisible()
    expect((await storedPost(title)).html).toContain('Escrevi e saí.')

    // O Voltar do navegador também fecha o editor e também salva.
    await page.getByRole('article', { name: title }).getByRole('button', { name: title }).click()
    await post.excerpt.fill('Resumo da pressa')
    await page.goBack()
    await expect(post.screen).toHaveCount(0)
    const stored = await storedPost(title)
    expect(stored.customExcerpt).toBe('Resumo da pressa')
    await removePost(stored.id)
  })

  test('post no ar só muda no site com Atualizar', async ({ page }) => {
    const title = `No ar ${RUN}`
    await openBlog(page)
    const post = await newPost(page)
    await post.title.fill(title)
    await post.button('Publicar').click()
    await page.getByRole('button', { name: 'Publicar agora', exact: true }).click()
    await page.getByRole('button', { name: 'Continuar no editor' }).click()
    await expect(post.button('Atualizar')).toBeDisabled()

    await post.excerpt.fill('Mudança ainda não enviada')
    await expect(post.state).toHaveText('Mudanças ainda fora do site')
    await page.waitForTimeout(2500)
    expect((await storedPost(title)).customExcerpt).toBeFalsy()

    await post.button('Posts').click()
    await page.getByRole('button', { name: 'Continuar editando' }).click()
    await expect(post.excerpt).toHaveValue('Mudança ainda não enviada')
    await post.button('Atualizar').click()
    await expect(page.getByText('Atualizado. Em menos de 1 minuto está no site.')).toBeVisible()
    const stored = await storedPost(title)
    expect(stored).toMatchObject({ status: 'published', customExcerpt: 'Mudança ainda não enviada' })
    await post.back()
    await removePost(stored.id)
  })

  test('duas pessoas no mesmo post: avisa em vez de apagar o trabalho da outra', async ({ page }) => {
    const title = `Dupla ${RUN}`
    const token = await apiLogin()
    const made = await blogApi<any>(token, 'POST', '/posts', { resource: 'post', title, html: '<p>Início.</p>', status: 'draft' })
    await openBlog(page)
    await page.goto(`/admin/blog?editar=${made.data.id}`)
    const post = writer(page)
    await expect(post.title).toHaveValue(title)
    await page.waitForTimeout(1100)
    await blogApi(token, 'PUT', `/posts/${made.data.id}`, { resource: 'post', title: `${title} da Ana`, updatedAt: made.data.updatedAt })

    await post.excerpt.fill('Resumo do Bruno')
    await expect(page.getByRole('alert').filter({ hasText: 'alterado em outro lugar' })).toBeVisible()
    await page.getByRole('button', { name: 'Carregar versão mais nova' }).click()
    await expect(post.title).toHaveValue(`${title} da Ana`)
    await removePost(made.data.id)
  })

  test('sem conexão, o texto fica guardado neste navegador e volta', async ({ page }) => {
    const title = `Sem internet ${RUN}`
    await openBlog(page)
    const post = await newPost(page)
    await page.route('**/api/root/blog/posts', (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()))
    await post.title.fill(title)
    await post.text.click()
    await page.keyboard.type('Escrito sem internet.')
    await expect(post.state).toContainText('Não salvou')

    page.once('dialog', (dialog) => dialog.accept())
    await page.unroute('**/api/root/blog/posts')
    await page.reload()
    await page.getByRole('button', { name: 'Recuperar' }).click()
    await expect(post.title).toHaveValue(title)
    await expect(post.text).toContainText('Escrito sem internet.')
    await post.saved()
    const stored = await storedPost(title)
    expect(stored.html).toContain('Escrito sem internet.')
    await removePost(stored.id)
  })

  test('se a tela quebrar, dá para continuar de onde parou', async ({ page }) => {
    const title = `Quebrou ${RUN}`
    await openBlog(page)
    const post = await newPost(page)
    await post.title.fill(title)
    await post.text.click()
    await page.keyboard.type('Texto antes do problema.')
    await page.evaluate(() => {
      const original = Element.prototype.scrollIntoView
      Element.prototype.scrollIntoView = () => {
        Element.prototype.scrollIntoView = original
        throw new Error('falha de teste')
      }
    })
    await page.keyboard.press('Enter')
    await page.keyboard.type('/')
    await page.getByRole('button', { name: 'Continuar escrevendo' }).click()
    await expect(post.title).toHaveValue(title)
    await expect(post.text).toContainText('Texto antes do problema.')
    await post.saved()
    await removePost((await storedPost(title)).id)
  })
})
