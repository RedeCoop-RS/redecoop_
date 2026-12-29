import { useEffect, useState, type FormEvent } from 'react'
import toast from 'react-hot-toast'
import { CheckCircle2, CircleAlert, FileJson } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { useModal } from '@/contexts/ModalContext'
import { blogErrorMessage, blogService, type BlogConnection as Connection, type GoogleConnection } from '@/services/blog.service'

interface BlogConnectionProps {
  connection: Connection | null
  onClose: () => void
  onSaved: () => void
}

function State({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  const Icon = ok ? CheckCircle2 : CircleAlert
  return <p className={`blog-state ${ok ? 'is-ok' : 'is-bad'}`}><Icon size={17} aria-hidden="true" /> <span>{children}</span></p>
}

function GhostSection({ connection, onSaved }: { connection: Connection | null; onSaved: () => void }) {
  const { confirm } = useModal()
  const [adminUrl, setAdminUrl] = useState(connection?.adminUrl || '')
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState<'test' | 'save' | null>(null)

  async function run(kind: 'test' | 'save') {
    setBusy(kind)
    try {
      if (kind === 'test') {
        const { site } = await blogService.testConnection({ adminUrl, apiKey: apiKey || undefined })
        toast.success(`Conectado a ${site.title || 'Ghost'} (versão ${site.version || '?'}).`)
      } else {
        await blogService.saveConnection({ adminUrl, apiKey: apiKey || undefined })
        setApiKey('')
        toast.success('Conexão salva.')
        onSaved()
      }
    } catch (error) {
      toast.error(blogErrorMessage(error))
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    const go = await confirm({ title: 'Remover a conexão salva?', message: 'O painel volta a usar a configuração do servidor, se houver. Nenhum post é apagado.', confirmLabel: 'Remover', cancelLabel: 'Voltar', variant: 'danger' })
    if (!go) return
    try {
      await blogService.deleteConnection()
      toast.success('Conexão removida.')
      onSaved()
    } catch (error) {
      toast.error(blogErrorMessage(error))
    }
  }

  return (
    <section className="blog-connect">
      <h3>Ghost <small>onde os posts ficam guardados</small></h3>
      {connection?.connected && connection.site && <State ok>Conectado a {connection.site.title} · {connection.site.url} · Ghost {connection.site.version}</State>}
      {connection?.error && <State ok={false}>{connection.error}</State>}
      <form className="blog-form" onSubmit={(event: FormEvent) => { event.preventDefault(); void run('save') }}>
        <label className="blog-field">
          <span className="blog-field__label">URL do Ghost</span>
          <input value={adminUrl} required placeholder="https://redecooprs.com.br" onChange={(event) => setAdminUrl(event.target.value)} />
        </label>
        <label className="blog-field">
          <span className="blog-field__label">Admin API key</span>
          <input value={apiKey} autoComplete="off" placeholder={connection?.keyHint ? `Salva (${connection.keyHint}). Preencha só para trocar` : 'id:segredo'} onChange={(event) => setApiKey(event.target.value)} />
          <span className="blog-hint">No Ghost Admin: Settings → Integrations → Add custom integration → copie a Admin API key. Ela fica cifrada no servidor.</span>
        </label>
        <div className="blog-form__actions">
          {connection?.saved && <button type="button" className="blog-link is-danger" onClick={() => void remove()}>Remover conexão salva</button>}
          <button type="button" className="blog-btn" disabled={busy !== null || !adminUrl} onClick={() => void run('test')}>{busy === 'test' ? 'Testando…' : 'Testar conexão'}</button>
          <button type="submit" className="blog-btn blog-btn--primary" disabled={busy !== null || !adminUrl}>{busy === 'save' ? 'Salvando…' : 'Salvar conexão'}</button>
        </div>
      </form>
    </section>
  )
}

function GoogleSection() {
  const { confirm } = useModal()
  const [google, setGoogle] = useState<GoogleConnection | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    blogService.google().then(setGoogle, (cause) => setError(blogErrorMessage(cause)))
  }, [])

  async function connect(file?: File) {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      setGoogle(await blogService.connectGoogle(await file.text()))
      toast.success('Search Console conectado. O mapa do site já foi entregue ao Google.')
    } catch (cause) {
      setError(blogErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  async function disconnect() {
    const go = await confirm({ title: 'Desconectar o Search Console?', message: 'Os avisos automáticos continuam. Você só deixa de ver no painel quando o post aparece no Google.', confirmLabel: 'Desconectar', cancelLabel: 'Voltar', variant: 'danger' })
    if (go) setGoogle(await blogService.disconnectGoogle())
  }

  return (
    <section className="blog-connect">
      <h3>Google <small>avisado sozinho a cada post</small></h3>
      {google && (google.noticesOff
        ? <State ok={false}>{google.noticesOff}</State>
        : <State ok>Aviso automático ligado: ao publicar, o painel avisa o Google, o Bing e outros buscadores.</State>)}
      {google?.connected && <State ok>Search Console conectado: {google.property} ({google.account})</State>}
      {google?.error && <State ok={false}>{google.error}</State>}
      {google?.connected ? (
        <div className="blog-form__actions"><button type="button" className="blog-link is-danger" onClick={() => void disconnect()}>Desconectar</button></div>
      ) : (
        <details className="blog-more">
          <summary>Conectar o Search Console (opcional)</summary>
          <p className="blog-hint">Entrega o mapa do site direto ao Google a cada post e mostra no painel quando ele aparece nos resultados. Faz uma vez só:</p>
          <ol className="blog-steps-list">
            <li>Em <a href="https://console.cloud.google.com/apis/library/searchconsole.googleapis.com" target="_blank" rel="noopener noreferrer">Google Cloud</a>, crie um projeto e ative a “Google Search Console API”.</li>
            <li>Em <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noopener noreferrer">Contas de serviço</a>, crie uma conta e, em Chaves, baixe uma chave do tipo JSON.</li>
            <li>No <a href="https://search.google.com/search-console/users" target="_blank" rel="noopener noreferrer">Search Console</a>, em Usuários e permissões, adicione o e-mail dessa conta com permissão “Total”.</li>
            <li>Escolha aqui o arquivo JSON que você baixou. Ele fica cifrado no servidor.</li>
          </ol>
          <label className="blog-btn">
            <FileJson size={16} aria-hidden="true" /> {busy ? 'Conferindo com o Google…' : 'Escolher o arquivo JSON'}
            <input type="file" hidden accept="application/json,.json" aria-label="Arquivo JSON da conta de serviço" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void connect(file) }} />
          </label>
        </details>
      )}
      {error && <State ok={false}>{error}</State>}
    </section>
  )
}

export function BlogConnection({ connection, onClose, onSaved }: BlogConnectionProps) {
  return (
    <Modal open onClose={onClose} title="Conexão" size="lg">
      <GhostSection connection={connection} onSaved={onSaved} />
      {connection?.configured && <GoogleSection />}
    </Modal>
  )
}
