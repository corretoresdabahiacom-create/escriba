// Sincronização entre dispositivos — armazena apenas dados CIFRADOS no navegador (AES-GCM, chave derivada do código de
// sincronização do usuário). O servidor nunca vê o conteúdo nem o código: só um identificador e um token derivados dele.
//   GET    /api/sync/:id   (x-sync-token)            → { rev, updatedAt, data } | 404
//   PUT    /api/sync/:id   (x-sync-token) {data,ifRev?} → { rev } | 409 { rev } se ifRev não confere
//   DELETE /api/sync/:id   (x-sync-token)            → { ok }
// Armazenamento: Workers KV (binding SYNC; plano gratuito, sem cartão). Cota gratuita do KV: ~1.000 gravações/dia no total.
import { json, fail, ipOf, makeLimiter, sha256Hex, safeEqual, readJson } from './util.js';

const ID = /^[a-f0-9]{32}$/;
const TOKEN = /^[a-f0-9]{64}$/;
const DATA = /^[A-Za-z0-9_\-+/=]+$/;
export const SYNC_MAX_BYTES = 4_000_000; // dado cifrado (base64) por conta
const TTL = 60 * 60 * 24 * 400;          // contas abandonadas expiram em ~13 meses; cada gravação renova
const limiter = makeLimiter(600_000);

export async function handleSync(request, env, url) {
  if (!env.SYNC) return fail(503, 'sync_off', 'A sincronização não está ativada neste servidor.');
  const id = url.pathname.split('/')[3] || '';
  if (!ID.test(id)) return fail(400, 'bad_id', 'Identificador de sincronização inválido.');
  const token = request.headers.get('x-sync-token') || '';
  if (!TOKEN.test(token)) return fail(401, 'bad_token', 'Token de sincronização ausente ou inválido.');

  const ip = ipOf(request);
  if (limiter(`ip:${ip}`, parseInt(env.SYNC_RATE_PER_10MIN || '60', 10))) return fail(429, 'rate_limited', 'Muitas requisições de sincronização. Aguarde alguns minutos.', { 'retry-after': '120' });

  const key = `sync:${id}`;
  const rec = await env.SYNC.get(key, 'json');
  const tokenHash = await sha256Hex(token);
  const authorized = !rec || safeEqual(rec.tokenHash, tokenHash);
  if (!authorized) return fail(401, 'bad_token', 'Token de sincronização inválido para este código.');

  if (request.method === 'GET') {
    if (!rec) return fail(404, 'not_found', 'Nada sincronizado ainda para este código.');
    return json({ rev: rec.rev, updatedAt: rec.updatedAt, data: rec.data });
  }

  if (request.method === 'DELETE') {
    if (rec) await env.SYNC.delete(key);
    return json({ ok: true });
  }

  if (request.method === 'PUT') {
    if (limiter(`id:${id}`, 20)) return fail(429, 'rate_limited', 'Gravações demais para este código. Aguarde alguns minutos.', { 'retry-after': '120' });
    const r = await readJson(request, SYNC_MAX_BYTES + 1000);
    if (r.error === 'too_large') return fail(413, 'too_large', 'Seus livros passam do limite de sincronização (4 MB cifrados).');
    if (r.error) return fail(400, 'bad_json', 'JSON inválido.');
    const { data, ifRev } = r.body || {};
    if (typeof data !== 'string' || data.length < 16 || !DATA.test(data)) return fail(400, 'bad_data', 'Dados inválidos.');
    if (data.length > SYNC_MAX_BYTES) return fail(413, 'too_large', 'Seus livros passam do limite de sincronização (4 MB cifrados).');
    if (rec && Number.isInteger(ifRev) && ifRev !== rec.rev) return json({ error: { code: 'conflict', message: 'Os dados mudaram em outro aparelho.' }, rev: rec.rev }, 409);
    const next = { tokenHash, rev: (rec?.rev || 0) + 1, updatedAt: Date.now(), data };
    await env.SYNC.put(key, JSON.stringify(next), { expirationTtl: TTL });
    return json({ rev: next.rev, updatedAt: next.updatedAt });
  }
  return fail(405, 'method', 'Método não permitido.');
}
