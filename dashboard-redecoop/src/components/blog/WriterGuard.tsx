import { Component, type ReactNode } from 'react'

/** Se a tela de escrever quebrar, o painel continua de pé: o rascunho mora fora dela e segue sendo guardado. */
export class WriterGuard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }

  static getDerivedStateFromError() {
    return { broken: true }
  }

  render() {
    if (!this.state.broken) return this.props.children
    return (
      <div className="blog-writer blog-writer--loading" role="alert">
        <p>Esta tela teve um problema. O que você escreveu está guardado.</p>
        <button type="button" className="blog-btn blog-btn--primary" onClick={() => this.setState({ broken: false })}>Continuar escrevendo</button>
      </div>
    )
  }
}
