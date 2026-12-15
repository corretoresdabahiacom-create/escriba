// Dados de quem responde pelo Escriba. PREENCHA antes de publicar ou cobrar.
// Estes valores aparecem no rodapé de todas as páginas, nos Termos de uso e na Política de privacidade.
// Enquanto um campo estiver entre colchetes, ele é mostrado como está (ex.: "[CNPJ]"), para ficar visível que falta.
export const EMPRESA = Object.freeze({
  marca: 'Escriba',
  razaoSocial: '[RAZÃO SOCIAL]',
  cnpj: '[CNPJ]',
  endereco: '[ENDEREÇO COMPLETO]',
  email: '[E-MAIL DE CONTATO]',
  encarregado: '[NOME DO ENCARREGADO DE DADOS]', // LGPD art. 41 (DPO); pode ser a própria pessoa responsável
  foro: '[CIDADE/UF DO FORO]',
});

// Versão dos Termos de uso e da Política de privacidade. Mude a data quando o texto mudar:
// quem compra o Passe Pro aceita esta versão (registrada no navegador e no pedido).
export const TERMOS_VERSAO = '2026-12-15';

export const pendente = (v) => /^\[.*\]$/.test(String(v || '').trim());
const emailOk = (v) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(String(v || ''));

/** Preenche os elementos [data-empresa="campo"] (texto) e [data-empresa-mail] (link mailto) dentro de `root`. */
export function preencherEmpresa(root = document) {
  for (const el of root.querySelectorAll('[data-empresa]')) {
    const v = EMPRESA[el.dataset.empresa];
    if (typeof v === 'string') el.textContent = v;
  }
  for (const a of root.querySelectorAll('a[data-empresa-mail]')) {
    a.textContent = EMPRESA.email;
    if (emailOk(EMPRESA.email)) a.href = `mailto:${EMPRESA.email}`; else a.removeAttribute('href');
  }
}

/** Rodapé padrão (HTML estático, sem dados vindos de usuário/IA). Use com preencherEmpresa(). */
export const RODAPE_HTML = `<div>© 2026 <span data-empresa="marca">Escriba</span> · <span data-empresa="razaoSocial"></span> · CNPJ <span data-empresa="cnpj"></span><br><span data-empresa="endereco"></span> · <a data-empresa-mail></a></div>
<nav class="legal-links" aria-label="Informações legais"><a href="termos.html">Termos de uso</a><a href="privacidade.html">Privacidade e cookies</a><a href="termos.html#reembolso">Reembolso</a><a href="index.html#duvidas">Dúvidas</a></nav>`;
