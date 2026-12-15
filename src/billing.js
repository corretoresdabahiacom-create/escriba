// Cobrança opcional — "Passe Pro" de pagamento único (Pix, cartão ou boleto) via Mercado Pago Checkout Pro.
// Sem contas: o pagamento gera uma LICENÇA (ESC-XXXX-XXXX-XXXX-XXXX) que o usuário guarda neste navegador.
// Ativado só quando existem os secrets MP_ACCESS_TOKEN e o binding KV `SYNC` (guarda pedidos e licenças).
//   POST /api/billing/checkout     → { url, order }   (cria o pedido e a preferência de pagamento)
//   POST /api/billing/webhook      → notificação do Mercado Pago (assinatura validada; o pagamento é SEMPRE reconsultado na API)
//   GET  /api/billing/order/:id    → { status: 'pending'|'paid', license?, expiresAt? }
//   GET  /api/billing/license      → { valid, expiresAt }   (cabeçalho x-license)
import { json, fail, ipOf, makeLimiter, safeEqual, readJson } from './util.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ORDER = /^[a-f0-9]{32}$/;
const LICENSE = /^ESC(-[A-Z2-9]{4}){4}$/;
const DAY = 86_400_000;
const limiter = makeLimiter(600_000);

const mpBase = (env) => String(env.MP_API_BASE || 'https://api.mercadopago.com').replace(/\/+$/, '');
export const billingEnabled = (env) => Boolean(env.MP_ACCESS_TOKEN && env.SYNC);
export function planInfo(env) {
  const price = Number(String(env.PRO_PRICE_BRL || '19.90').replace(',', '.'));
  return { name: String(env.PRO_NAME || 'Passe Pro'), priceBRL: Number.isFinite(price) && price >= 1 ? Math.round(price * 100) / 100 : 19.9, days: Math.min(Math.max(parseInt(env.PRO_DAYS || '30', 10) || 30, 1), 366) };
}

const randHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
function newLicense() {
  const r = crypto.getRandomValues(new Uint8Array(16));
  const s = [...r].map((b) => ALPHABET[b % 32]).join('');
  return `ESC-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}`;
}
async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Valida o cabeçalho x-signature do Mercado Pago: HMAC-SHA256 de "id:<data.id>;request-id:<x-request-id>;ts:<ts>;". */
export async function verifySignature(request, dataId, secret) {
  const sig = request.headers.get('x-signature') || '';
  const parts = Object.fromEntries(sig.split(',').map((p) => p.trim().split('=').map((x) => x.trim())).filter((a) => a.length === 2));
  if (!parts.ts || !parts.v1) return false;
  const reqId = request.headers.get('x-request-id');
  let manifest = '';
  if (dataId) manifest += `id:${/^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId};`;
  if (reqId) manifest += `request-id:${reqId};`;
  manifest += `ts:${parts.ts};`;
  return safeEqual(await hmacHex(secret, manifest), parts.v1.toLowerCase());
}

/** Licença Pro válida? Devolve { valid, expiresAt }. */
export async function licenseStatus(env, key) {
  if (!env.SYNC || !LICENSE.test(String(key || ''))) return { valid: false };
  const rec = await env.SYNC.get(`lic:${key}`, 'json');
  if (!rec || rec.revoked || rec.expiresAt < Date.now()) return { valid: false };
  return { valid: true, expiresAt: rec.expiresAt };
}

async function mpFetch(env, path, init = {}) {
  const r = await fetch(`${mpBase(env)}${path}`, { ...init, headers: { authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, 'content-type': 'application/json', ...(init.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${j?.message || j?.error || 'erro'}`);
  return j;
}

async function checkout(request, env) {
  if (limiter(`co:${ipOf(request)}`, 10)) return fail(429, 'rate_limited', 'Muitas tentativas. Aguarde alguns minutos.', { 'retry-after': '120' });
  const plan = planInfo(env);
  const id = randHex(16);
  const site = String(env.PUBLIC_URL || new URL(request.url).origin).replace(/\/+$/, '');
  const back = `${site}/estudio.html?pedido=${id}`;
  // registro do aceite: versão dos Termos/Política marcada na caixa de confirmação antes de pagar (prova do consentimento)
  const sent = await readJson(request, 2_000);
  const termsVersion = String(sent.body?.termsVersion || '');
  const terms = /^[\w.-]{1,32}$/.test(termsVersion) ? { version: termsVersion, acceptedAt: Date.now() } : null;
  await env.SYNC.put(`order:${id}`, JSON.stringify({ status: 'pending', createdAt: Date.now(), terms }), { expirationTtl: 7 * 86400 });
  const pref = await mpFetch(env, '/checkout/preferences', {
    method: 'POST',
    body: JSON.stringify({
      items: [{ id: 'escriba-pro', title: `Escriba — ${plan.name} (${plan.days} dias)`, quantity: 1, currency_id: 'BRL', unit_price: plan.priceBRL }],
      external_reference: id,
      notification_url: `${site}/api/billing/webhook`,
      back_urls: { success: back, pending: back, failure: back },
      ...(site.startsWith('https://') ? { auto_return: 'approved' } : {}),
      statement_descriptor: 'ESCRIBA',
    }),
  });
  const url = env.MP_SANDBOX === '1' ? pref.sandbox_init_point || pref.init_point : pref.init_point;
  if (!url) throw new Error('Mercado Pago não devolveu o link de pagamento.');
  return json({ url, order: id });
}

async function webhook(request, env, url) {
  if (limiter(`wh:${ipOf(request)}`, 300)) return fail(429, 'rate_limited', 'Muitas notificações.', { 'retry-after': '60' });
  const raw = await readJson(request, 20_000);
  const body = raw.body || {};
  const dataId = String(url.searchParams.get('data.id') || body?.data?.id || '');
  const type = String(url.searchParams.get('type') || url.searchParams.get('topic') || body?.type || '');
  if (env.MP_WEBHOOK_SECRET && !(await verifySignature(request, dataId, env.MP_WEBHOOK_SECRET))) return fail(401, 'bad_signature', 'Assinatura inválida.');
  if (type !== 'payment' || !/^\d{3,20}$/.test(dataId)) return json({ ok: true, ignored: true });

  // fonte da verdade: consulta o pagamento na API do Mercado Pago com o NOSSO token
  const pay = await mpFetch(env, `/v1/payments/${dataId}`);
  const orderId = String(pay.external_reference || '');
  if (!ORDER.test(orderId)) return json({ ok: true, ignored: true });
  const order = await env.SYNC.get(`order:${orderId}`, 'json');
  if (!order) return json({ ok: true, ignored: true });
  const plan = planInfo(env);

  if (['refunded', 'cancelled', 'charged_back'].includes(pay.status)) {
    if (order.license) {
      const lic = await env.SYNC.get(`lic:${order.license}`, 'json');
      if (lic) await env.SYNC.put(`lic:${order.license}`, JSON.stringify({ ...lic, revoked: true }), { expirationTtl: 60 * 86400 });
      await env.SYNC.put(`order:${orderId}`, JSON.stringify({ ...order, status: 'revoked' }), { expirationTtl: 60 * 86400 });
    }
    return json({ ok: true, revoked: Boolean(order.license) });
  }
  if (pay.status !== 'approved' || pay.currency_id !== 'BRL' || Number(pay.transaction_amount) < plan.priceBRL - 0.011) return json({ ok: true, status: pay.status });
  if (order.status === 'paid' || order.license) return json({ ok: true, duplicate: true }); // idempotente

  const license = newLicense();
  const expiresAt = Date.now() + plan.days * DAY;
  await env.SYNC.put(`lic:${license}`, JSON.stringify({ order: orderId, paymentId: String(pay.id), createdAt: Date.now(), expiresAt }), { expirationTtl: (plan.days + 60) * 86400 });
  await env.SYNC.put(`order:${orderId}`, JSON.stringify({ status: 'paid', license, expiresAt, paymentId: String(pay.id), createdAt: order.createdAt, terms: order.terms || null }), { expirationTtl: 90 * 86400 });
  return json({ ok: true, paid: true });
}

export async function handleBilling(request, env, url) {
  if (!billingEnabled(env)) return fail(503, 'billing_off', 'A cobrança não está ativada neste servidor.');
  const sub = url.pathname.replace(/^\/api\/billing\/?/, '');
  try {
    if (sub === 'checkout' && request.method === 'POST') return await checkout(request, env);
    if (sub === 'webhook' && request.method === 'POST') return await webhook(request, env, url);
    if (sub.startsWith('order/') && request.method === 'GET') {
      if (limiter(`or:${ipOf(request)}`, 120)) return fail(429, 'rate_limited', 'Muitas consultas.', { 'retry-after': '60' });
      const id = sub.slice(6);
      if (!ORDER.test(id)) return fail(400, 'bad_order', 'Pedido inválido.');
      const o = await env.SYNC.get(`order:${id}`, 'json');
      if (!o) return fail(404, 'not_found', 'Pedido não encontrado ou expirado.');
      return o.status === 'paid' ? json({ status: 'paid', license: o.license, expiresAt: o.expiresAt }) : json({ status: o.status === 'revoked' ? 'revoked' : 'pending' });
    }
    if (sub === 'license' && request.method === 'GET') {
      if (limiter(`li:${ipOf(request)}`, 120)) return fail(429, 'rate_limited', 'Muitas consultas.', { 'retry-after': '60' });
      return json(await licenseStatus(env, request.headers.get('x-license')));
    }
  } catch (e) {
    return fail(502, 'billing_error', 'Não foi possível falar com o Mercado Pago agora. Tente novamente em instantes.');
  }
  return fail(404, 'not_found', 'Rota não encontrada.');
}
