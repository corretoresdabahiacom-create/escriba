// Páginas estáticas (landing, termos, privacidade): preenche os dados da empresa no rodapé e no texto
// e, na landing, mostra o preço e o prazo reais do Passe Pro informados pelo servidor (/api/health).
import { preencherEmpresa } from './empresa.js';

preencherEmpresa(document);

const planos = document.querySelectorAll('[data-plano]');
if (planos.length) {
  const base = String(globalThis.ESCRIBA_CONFIG?.apiBase || '').replace(/\/+$/, '');
  const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  fetch(`${base}/api/health`).then((r) => (r.ok ? r.json() : null)).then((h) => {
    if (!h || !h.billing) { for (const el of document.querySelectorAll('[data-so-com-pro]')) el.hidden = true; return; }
    for (const el of planos) {
      const k = el.dataset.plano;
      if (k === 'preco') el.textContent = brl(h.billing.priceBRL);
      else if (k === 'dias') el.textContent = String(h.billing.days);
      else if (k === 'nome') el.textContent = h.billing.name;
    }
  }).catch(() => { for (const el of document.querySelectorAll('[data-so-com-pro]')) el.hidden = true; });
}
