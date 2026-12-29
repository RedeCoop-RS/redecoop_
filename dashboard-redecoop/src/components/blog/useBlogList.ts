import { useCallback, useEffect, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { useModal } from '@/contexts/ModalContext'
import { blogErrorMessage, blogService, type BlogList, type BlogPost, type BlogResource } from '@/services/blog.service'
import { plural } from './format'

export interface BlogFilters {
  page: number
  search: string
  status: string
  tag: string
  author: string
  order: string
}

export type RowAction = 'publish' | 'unpublish' | 'feature' | 'unfeature' | 'duplicate' | 'delete'
export type BulkAction = 'publish' | 'unpublish' | 'delete'

export const NO_FILTERS: BlogFilters = { page: 1, search: '', status: 'all', tag: '', author: '', order: 'updated_at desc' }

const DONE: Record<RowAction, string> = {
  publish: 'Publicado. Em menos de 1 minuto está no site.',
  unpublish: 'Saiu do site e voltou para rascunho.',
  feature: 'Destacado no site.',
  unfeature: 'Destaque removido.',
  duplicate: 'Cópia criada como rascunho.',
  delete: 'Excluído.',
}

export function useBlogList(resource: BlogResource, ready: boolean) {
  const { confirm } = useModal()
  const [filters, setFilters] = useState<BlogFilters>(NO_FILTERS)
  const [list, setList] = useState<BlogList | null>(null)
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<string[]>([])
  const turn = useRef(0)

  const load = useCallback(async (quiet = false) => {
    if (!ready) return
    const mine = (turn.current += 1)
    if (!quiet) setLoading(true)
    try {
      const next = await blogService.list({ resource, limit: 15, ...filters })
      if (mine !== turn.current) return
      setList(next)
      setSelected((ids) => ids.filter((id) => next.items.some((item) => item.id === id)))
    } catch (error) {
      if (mine === turn.current && !quiet) toast.error(blogErrorMessage(error))
    } finally {
      if (mine === turn.current) setLoading(false)
    }
  }, [filters, ready, resource])

  useEffect(() => {
    void load()
  }, [load])

  // Enquanto algum post espera o aviso aos buscadores, a lista se atualiza sozinha.
  const waiting = Object.values(list?.search || {}).includes('waiting')
  useEffect(() => {
    if (!waiting) return
    const timer = window.setTimeout(() => void load(true), 6000)
    return () => window.clearTimeout(timer)
  }, [waiting, list, load])

  const filter = useCallback((patch: Partial<BlogFilters>) => {
    setFilters((current) => ({ ...current, ...patch, page: patch.page ?? 1 }))
  }, [])

  async function ask(action: RowAction, title: string, message: string): Promise<boolean> {
    return confirm({
      title,
      message,
      confirmLabel: action === 'delete' ? 'Excluir' : 'Despublicar',
      cancelLabel: 'Voltar',
      variant: 'danger',
    })
  }

  async function act(item: BlogPost, action: RowAction) {
    const name = `“${item.title || 'Sem título'}”`
    if (action === 'delete' && !await ask(action, 'Excluir de vez?', `${name} será apagado do Ghost e do site. Não dá para desfazer.`)) return
    if (action === 'unpublish' && item.status === 'published' && !await ask(action, 'Despublicar?', `${name} sai do site agora e volta a ser rascunho. O link dele para de funcionar.`)) return
    const body = { resource, updatedAt: item.updatedAt }
    try {
      if (action === 'delete') await blogService.remove(item.id, resource)
      else if (action === 'duplicate') await blogService.duplicate(item.id, resource)
      else if (action === 'unpublish') await blogService.unpublish(item.id, body)
      else if (action === 'publish') await blogService.publish(item.id, body)
      else await blogService.update(item.id, { ...body, featured: action === 'feature' })
      toast.success(DONE[action])
    } catch (error) {
      toast.error(blogErrorMessage(error))
    }
    await load()
  }

  async function bulk(action: BulkAction) {
    const chosen = (list?.items || []).filter((item) => selected.includes(item.id))
    if (!chosen.length) return
    const many = plural(chosen.length, 'item', 'itens')
    if (action === 'delete' && !await ask(action, `Excluir ${many}?`, 'Eles serão apagados do Ghost e do site. Não dá para desfazer.')) return
    if (action === 'unpublish' && !await ask(action, `Despublicar ${many}?`, 'Eles saem do site agora e voltam a ser rascunho.')) return
    try {
      const result = await blogService.bulk({ action, items: chosen.map((item) => ({ id: item.id, resource, updatedAt: item.updatedAt })) })
      if (result.failed.length) toast.error(`${plural(result.failed.length, 'item falhou', 'itens falharam')}: ${result.failed[0].message}`)
      else toast.success('Pronto.')
      setSelected([])
    } catch (error) {
      toast.error(blogErrorMessage(error))
    }
    await load()
  }

  return { filters, filter, list, loading, selected, setSelected, load, act, bulk }
}

export type BlogListControl = ReturnType<typeof useBlogList>
