import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../src/worker.js';
import { verifySignature, planInfo } from '../src/billing.js';

const fakeKV = () => { const m = new Map(); return { async get(k, t) { const v = m.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); }, _m: m }; };
const SECRET = 'segredo-de-teste-do-webhook';
const FAKE_TOKEN = 'token-falso-somente-para-testes';
const mkEnv = (extra = {}) => ({ SYNC: fakeKV(), MP_ACCESS_TOKEN: FAKE_TOKEN, MP_WEBHOOK_SECRET: SECRET, MOCK_LLM: '1', PRO_PRICE_BRL: '19,90', PRO_DAYS: '30', PUBLIC_URL: 'https://escriba.test', ...extra });
const call = (env, path, { method = 'GET', headers = {}, body } = {}) => worker.fetch(new Request('https://escriba.test' + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }), env);

/** Mercado Pago falso: registra chamadas e devolve pagamentos configuráveis. */
function fakeMp(payments = {}) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ path: u.pathname, method: init.method || 'GET', auth: init.headers?.authorization, body: init.body ? JSON.parse(init.body) : null });
    if (u.pathname === '/checkout/preferences') return new Response(JSON.stringify({ id: 'pref1', init_point: 'https://mp.test/checkout?pref=pref1', sandbox_init_point: 'https://sandbox.mp.test/x' }), { status: 201 });
    const m = /^\/v1\/payments\/(\d+)$/.exec(u.pathname);
    if (m && payments[m[1]]) return new Response(JSON.stringify(payments[m[1]]), { status: 200 });
    return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
const sign = (dataId, reqId = 'req-1', ts = '1700000000') => ({ 'x-request-id': reqId, 'x-signature': `ts=${ts},v1=${createHmac('sha256', SECRET).update(`id:${dataId};request-id:${reqId};ts:${ts};`).digest('hex')}` });
const hook = (env, dataId, headers = sign(dataId)) => call(env, `/api/billing/webhook?type=payment&data.id=${dataId}`, { method: 'POST', headers, body: { type: 'payment', data: { id: dataId } } });
const pay = (id, order, over = {}) => ({ id, status: 'approved', currency_id: 'BRL', transaction_amount: 19.9, external_reference: order, ...over });

test('health só anuncia cobrança com token do MP e KV; preço aceita vírgula', async () => {
  assert.deepEqual(planInfo({ PRO_PRICE_BRL: '19,90' }), { name: 'Passe Pro', priceBRL: 19.9, days: 30 });
  const on = await (await call(mkEnv(), '/api/health')).json();
  assert.deepEqual(on.billing, { name: 'Passe Pro', priceBRL: 19.9, days: 30 });
  assert.equal((await (await call(mkEnv({ MP_ACCESS_TOKEN: '' }), '/api/health')).json()).billing, null);
  assert.equal((await (await call(mkEnv({ SYNC: undefined }), '/api/health')).json()).billing, null);
  assert.equal((await call(mkEnv({ MP_ACCESS_TOKEN: '' }), '/api/billing/checkout', { method: 'POST' })).status, 503);
});

test('assinatura do webhook: válida passa; adulterada, sem cabeçalho ou outro id falham', async () => {
  const mk = (h) => new Request('https://x.test/', { headers: h });
  assert.equal(await verifySignature(mk(sign('123456')), '123456', SECRET), true);
  assert.equal(await verifySignature(mk(sign('123456')), '999999', SECRET), false);
  assert.equal(await verifySignature(mk({}), '123456', SECRET), false);
  assert.equal(await verifySignature(mk({ ...sign('123456'), 'x-signature': 'ts=1,v1=' + '0'.repeat(64) }), '123456', SECRET), false);
});

test('fluxo completo: checkout → webhook assinado → licença → Pro libera limites → reembolso revoga', async () => {
  const env = mkEnv({ RATE_LIMIT_PER_10MIN: '1' });
  let mp = fakeMp();
  try {
    const co = await (await call(env, '/api/billing/checkout', { method: 'POST' })).json();
    assert.match(co.order, /^[a-f0-9]{32}$/); assert.equal(co.url, 'https://mp.test/checkout?pref=pref1');
    const pref = mp.calls.find((c) => c.path === '/checkout/preferences');
    assert.ok(pref.auth.endsWith(FAKE_TOKEN));
    assert.equal(pref.body.items[0].unit_price, 19.9); assert.equal(pref.body.items[0].currency_id, 'BRL');
    assert.equal(pref.body.external_reference, co.order);
    assert.equal(pref.body.notification_url, 'https://escriba.test/api/billing/webhook');
    assert.equal(pref.body.back_urls.success, `https://escriba.test/estudio.html?pedido=${co.order}`);
    assert.equal((await (await call(env, `/api/billing/order/${co.order}`)).json()).status, 'pending');

    // assinatura inválida → 401 e nada é consultado no MP
    const before = mp.calls.length;
    assert.equal((await hook(env, '5551', { 'x-signature': 'ts=1,v1=00', 'x-request-id': 'r' })).status, 401);
    assert.equal(mp.calls.length, before);
    mp.restore();

    // pendente / valor menor / referência desconhecida → sem licença
    mp = fakeMp({ 5551: pay(5551, co.order, { status: 'pending' }), 5552: pay(5552, co.order, { transaction_amount: 1 }), 5553: pay(5553, 'f'.repeat(32)) });
    for (const id of ['5551', '5552', '5553']) assert.equal((await hook(env, id)).status, 200);
    assert.equal((await (await call(env, `/api/billing/order/${co.order}`)).json()).status, 'pending');
    mp.restore();

    // aprovado → licença (idempotente)
    mp = fakeMp({ 5554: pay(5554, co.order) });
    assert.equal((await (await hook(env, '5554')).json()).paid, true);
    assert.equal((await (await hook(env, '5554', sign('5554', 'req-2'))).json()).duplicate, true);
    const paid = await (await call(env, `/api/billing/order/${co.order}`)).json();
    assert.equal(paid.status, 'paid'); assert.match(paid.license, /^ESC(-[A-Z2-9]{4}){4}$/);
    assert.ok(paid.expiresAt > Date.now() + 29 * 86400000 && paid.expiresAt < Date.now() + 31 * 86400000);
    assert.equal([...env.SYNC._m.keys()].filter((k) => k.startsWith('lic:')).length, 1);
    mp.restore();

    assert.equal((await (await call(env, '/api/billing/license', { headers: { 'x-license': paid.license } })).json()).valid, true);
    assert.equal((await (await call(env, '/api/billing/license', { headers: { 'x-license': 'ESC-AAAA-BBBB-CCCC-DDDD' } })).json()).valid, false);

    // limites: gratuito leva 429 no 2º pedido; Pro não
    const gen = { task: 'outline', system: 's', messages: [{ role: 'user', content: 'TEMA: x\nNUMERO_DE_CAPITULOS: 3' }] };
    const g = (h) => call(env, '/api/generate', { method: 'POST', headers: h, body: gen });
    assert.equal((await g({})).status, 200); assert.equal((await g({})).status, 429);
    for (let i = 0; i < 3; i++) assert.equal((await g({ 'x-license': paid.license })).status, 200);
    assert.equal((await g({ 'x-license': 'ESC-ZZZZ-ZZZZ-ZZZZ-ZZZZ' })).status, 429); // licença inexistente = gratuito

    // reembolso revoga
    mp = fakeMp({ 5554: pay(5554, co.order, { status: 'refunded' }) });
    assert.equal((await (await hook(env, '5554', sign('5554', 'req-3'))).json()).revoked, true);
    assert.equal((await (await call(env, '/api/billing/license', { headers: { 'x-license': paid.license } })).json()).valid, false);
  } finally { mp.restore(); }
});

test('sem segredo de webhook ainda exige confirmação na API do MP; falha do MP vira 502', async () => {
  const env = mkEnv({ MP_WEBHOOK_SECRET: '' });
  const mp = fakeMp({});
  try {
    assert.equal((await hook(env, '777', {})).status, 502); // pagamento inexistente no MP → erro (MP reenvia)
    assert.equal((await call(env, '/api/billing/webhook?type=merchant_order&data.id=1', { method: 'POST', body: {} })).status, 200); // tipo ignorado
    assert.equal((await call(env, '/api/billing/order/xyz')).status, 400);
  } finally { mp.restore(); }
});

test('checkout registra a versão dos termos aceita no pedido e a mantém após o pagamento', async () => {
  const env = mkEnv();
  const mp = fakeMp();
  try {
    const co = await (await call(env, '/api/billing/checkout', { method: 'POST', body: { termsVersion: '2026-12-14' } })).json();
    const rec = JSON.parse(env.SYNC._m.get(`order:${co.order}`));
    assert.equal(rec.terms.version, '2026-12-14'); assert.ok(rec.terms.acceptedAt > 0);
    mp.restore();
    const mp2 = fakeMp({ 555001: pay(555001, co.order) });
    try { assert.equal((await hook(env, '555001')).status, 200); } finally { mp2.restore(); }
    const paid = JSON.parse(env.SYNC._m.get(`order:${co.order}`));
    assert.equal(paid.status, 'paid'); assert.equal(paid.terms.version, '2026-12-14');
    // versão inválida não é registrada; checkout sem corpo continua funcionando
    const mp3 = fakeMp();
    try {
      const bad = await (await call(env, '/api/billing/checkout', { method: 'POST', body: { termsVersion: '<script>' } })).json();
      assert.equal(JSON.parse(env.SYNC._m.get(`order:${bad.order}`)).terms, null);
      assert.equal((await call(env, '/api/billing/checkout', { method: 'POST' })).status, 200);
    } finally { mp3.restore(); }
  } finally { mp.restore(); }
});
