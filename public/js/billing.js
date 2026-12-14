// Cliente da cobrança ("Passe Pro"): cria o pedido, segue o pagamento e guarda a licença neste navegador.
const cfg = () => globalThis.ESCRIBA_CONFIG || {};
const apiBase = () => String(cfg().apiBase || '').replace(/\/+$/, '');
const PKEY = 'escriba.v1.pendingOrder';
export const LICENSE_RE = /^ESC(-[A-Z2-9]{4}){4}$/;

export class BillingError extends Error { constructor(m, code = 'billing') { super(m); this.code = code; } }

async function api(path, init) {
  let r;
  try { r = await fetch(`${apiBase()}/api/billing/${path}`, init); } catch { throw new BillingError('Sem conexão com o servidor.', 'network'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new BillingError(j?.error?.message || `Erro ${r.status}.`, j?.error?.code || 'billing');
  return j;
}

export const normalizeLicense = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^ESC/, '').match(/.{1,4}/g)?.reduce((a, g) => `${a}-${g}`, 'ESC') || '';

export const getPending = () => { try { return localStorage.getItem(PKEY) || ''; } catch { return ''; } };
export const setPending = (id) => { try { id ? localStorage.setItem(PKEY, id) : localStorage.removeItem(PKEY); } catch { /* ignora */ } };

/** Registra neste navegador que a pessoa aceitou os termos (versão e data), antes de pagar. */
const TKEY = 'escriba.v1.termsAccepted';
export const saveTermsAcceptance = (version) => { try { localStorage.setItem(TKEY, JSON.stringify({ version: String(version), at: new Date().toISOString() })); } catch { /* ignora */ } };
export const getTermsAcceptance = () => { try { return JSON.parse(localStorage.getItem(TKEY) || 'null'); } catch { return null; } };

/** Cria o pedido (com a versão dos termos aceita) e devolve a URL de pagamento do Mercado Pago. */
export async function startCheckout({ termsVersion = '' } = {}) {
  const j = await api('checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ termsVersion }) });
  if (!/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(j.url || '')) throw new BillingError('Resposta de pagamento inválida.');
  setPending(j.order);
  return j;
}
export const orderStatus = (id) => api(`order/${encodeURIComponent(id)}`);
export const checkLicense = (key) => api('license', { headers: { 'x-license': key } });

/** Consulta o pedido até ficar pago (ou esgotar as tentativas). `onTick` recebe o nº da tentativa. */
export async function waitForPayment(id, { tries = 40, every = 3000, onTick, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let i = 0; i < tries; i++) {
    const o = await orderStatus(id);
    if (o.status === 'paid') return o;
    if (o.status === 'revoked') throw new BillingError('Este pagamento foi estornado ou cancelado.', 'revoked');
    onTick?.(i + 1);
    await sleep(every);
  }
  return null;
}
