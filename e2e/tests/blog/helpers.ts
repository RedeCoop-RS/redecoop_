import { expect, type Page } from '@playwright/test'
import { API, apiLogin, loginUi } from '../helpers'

export async function blogApi<T = any>(token: string | null, method: string, path: string, body?: unknown) {
  const response = await fetch(`${API}/root/blog${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = text
  }
  return { status: response.status, data: (json?.data ?? json) as T }
}

export async function openBlog(page: Page) {
  await loginUi(page)
  await page.goto('/admin/blog')
  await page.getByRole('heading', { name: 'Blog', level: 1 }).waitFor()
  await expect(page.getByText(/^\s*Conectado/)).toBeVisible()
}

/** Tela de escrever um post novo, com os campos à mão. */
export async function newPost(page: Page) {
  await page.getByRole('button', { name: 'Novo post' }).click()
  return writer(page)
}

export function writer(page: Page) {
  const screen = page.getByRole('dialog', { name: /Editor de (post|página)/ })
  return {
    screen,
    title: screen.getByRole('textbox', { name: 'Título', exact: true }),
    excerpt: screen.getByRole('textbox', { name: 'Resumo', exact: true }),
    text: screen.getByRole('textbox', { name: 'Conteúdo' }),
    status: screen.locator('.blog-status'),
    state: screen.locator('.blog-save-state'),
    settings: screen.getByRole('complementary', { name: 'Configurações do post' }),
    button: (name: string | RegExp) => screen.getByRole('button', { name, exact: typeof name === 'string' }),
    saved: () => expect(screen.locator('.blog-save-state')).toHaveText('Salvo'),
    back: async () => {
      await screen.getByRole('button', { name: /^(Posts|Páginas)$/ }).click()
      await expect(screen).toHaveCount(0)
    },
  }
}

/** Escolhe uma opção do menu ⋯ de um post da lista. */
export async function rowAction(page: Page, title: string, action: string) {
  await page.getByRole('article', { name: title, exact: true }).getByRole('button', { name: 'Mais ações' }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

/** O post como ficou guardado no Ghost. */
export async function storedPost(title: string): Promise<any> {
  const token = await apiLogin()
  const list = await blogApi(token, 'GET', `/posts?resource=post&search=${encodeURIComponent(title)}`)
  const id = list.data.items.find((item: { title: string }) => item.title === title)?.id
  expect(id, `“${title}” guardado no Ghost`).toBeTruthy()
  return (await blogApi(token, 'GET', `/posts/${id}?resource=post`)).data
}

export async function removePost(id: string) {
  await blogApi(await apiLogin(), 'DELETE', `/posts/${id}?resource=post`)
}

export function ghostUrl() {
  return (process.env.GHOST_ADMIN_URL || 'http://127.0.0.1:2368').replace(/\/+$/, '')
}

export { apiLogin }
