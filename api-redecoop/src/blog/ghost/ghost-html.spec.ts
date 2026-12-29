import { readingStats, sanitizeBlogHtml } from './ghost-html';

describe('HTML do blog', () => {
  it('remove script e iframe de origem desconhecida', () => {
    const clean = sanitizeBlogHtml(
      '<p>Olá</p><script>alert(1)</script><iframe src="https://evil.example/x"></iframe><iframe src="https://www.youtube.com/embed/abc"></iframe>',
    );
    expect(clean).toContain('<p>Olá</p>');
    expect(clean).not.toContain('script');
    expect(clean).not.toContain('evil.example');
    expect(clean).toContain('youtube.com/embed/abc');
  });

  it('mantém tabela, citação, código, imagem https e callout', () => {
    const clean = sanitizeBlogHtml(
      '<h2>Título</h2><blockquote><p>Citação</p></blockquote><pre><code>const a = 1</code></pre><img src="https://cdn.example/a.png" alt="foto"><table><tr><td>1</td></tr></table><div class="kg-callout-card"><div class="kg-callout-text"><p>Nota</p></div></div>',
    );
    expect(clean).toContain('<h2>Título</h2>');
    expect(clean).toContain('<blockquote>');
    expect(clean).toContain('<code>');
    expect(clean).toContain('cdn.example/a.png');
    expect(clean).toContain('<table>');
    expect(clean).toContain('kg-callout-card');
  });

  describe('cartões que o painel não edita', () => {
    const seal = (raw: string) => `<div data-ghost-card="${encodeURIComponent(raw)}"></div>`;
    const widget = '<!--kg-card-begin: html-->\n<div onclick="x()"><!-- mapa --><script>mapa()</script></div>\n<!--kg-card-end: html-->';

    it('o que já está no post volta igual, letra por letra', () => {
      const stored = `<p>antes</p>\n${widget}\n<p>fim</p>`;
      expect(sanitizeBlogHtml(`<p>novo</p>${seal(widget)}<p>fim</p>`, stored)).toBe(`<p>novo</p>${widget}<p>fim</p>`);
    });

    it('tuíte e vídeo incorporados voltam com script, mesmo reescritos pelo navegador', () => {
      const stored =
        '<p>antes</p><figure class="kg-card kg-embed-card"><blockquote class="twitter-tweet"><p>Safra&nbsp;boa &amp; farta<br/></p></blockquote><script async src="https://platform.twitter.com/widgets.js" charset=\'utf-8\'></script></figure><svg viewBox="0 0 24 24"><path d="M1 2"/></svg>';
      const read =
        '<figure class="kg-card kg-embed-card"><blockquote class="twitter-tweet"><p>Safra\u00a0boa &amp; farta<br></p></blockquote><script async="" src="https://platform.twitter.com/widgets.js" charset="utf-8"></script></figure>';
      expect(sanitizeBlogHtml(seal(read), stored)).toBe(read);
      const icon = '<svg viewBox="0 0 24 24"><path d="M1 2"></path></svg>';
      expect(sanitizeBlogHtml(seal(icon), stored)).toBe(icon);
      expect(sanitizeBlogHtml(seal(read.replace('platform.twitter.com', 'evil.example')), stored)).not.toContain('<script');
    });

    it('o que não está no post perde script e evento', () => {
      const clean = sanitizeBlogHtml(`<p>novo</p>${seal(widget)}`, '<p>outro post</p>');
      expect(clean).toContain('<!--kg-card-begin: html-->');
      expect(clean).not.toMatch(/script|onclick|mapa\(/);
    });

    it('cartão do Ghost com marcação antiga passa com tudo que o Ghost precisa para remontar', () => {
      const file =
        '<div class="kg-card kg-file-card"><a class="kg-file-card-container" href="https://x.test/f.pdf" title="Download" download=""><div class="kg-file-card-title">Estatuto</div><svg viewBox="0 0 24 24"><path d="M1 2"></path></svg></a></div>';
      const toggle = '<div class="kg-card kg-toggle-card" data-kg-toggle-state="close"><button aria-label="Abrir">+</button></div>';
      const video = '<figure class="kg-card kg-video-card" data-kg-thumbnail="https://x.test/v.jpg"><video src="https://x.test/v.mp4" playsinline="" style="background: url(\'https://x.test/v.jpg\')"></video></figure>';
      for (const raw of [file, toggle, video]) {
        const clean = sanitizeBlogHtml(seal(raw), '');
        for (const part of raw.match(/(?:class|href|src|d|viewBox|data-[\w-]+|download|aria-label)="[^"]*"/g) || []) {
          expect(clean.replace(/&#39;/g, "'")).toContain(part.replace('=""', ''));
        }
      }
    });

    it('lacre estragado ou forjado não derruba nem escapa do filtro', () => {
      expect(sanitizeBlogHtml('<p>a</p><div data-ghost-card="%E0%A4%A"></div>')).toBe('<p>a</p>');
      expect(sanitizeBlogHtml('<div data-ghost-card="x" onclick="y()"></div>')).toBe('<div></div>');
    });
  });

  it('link de telefone é permitido e javascript: não', () => {
    expect(sanitizeBlogHtml('<a href="tel:+5551999990000">ligar</a>')).toContain('href="tel:+5551999990000"');
    expect(sanitizeBlogHtml('<a href="javascript:x()">ligar</a>')).not.toContain('javascript');
  });

  it('conta palavras e tempo de leitura', () => {
    expect(readingStats('<p>um dois três</p>')).toEqual({ wordCount: 3, readingTime: 1 });
    expect(readingStats('')).toEqual({ wordCount: 0, readingTime: 0 });
  });
});
