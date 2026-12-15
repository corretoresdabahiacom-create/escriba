// Utilitários compartilhados pelas rotas do Worker.
export const baseHeaders = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000',
  // respostas da API são JSON: nada deve ser carregado, executado ou embutido a partir delas
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...baseHeaders, ...extra } });
}
export const fail = (status, code, message, extra) => json({ error: { code, message } }, status, extra);

export const ipOf = (request) => request.headers.get('cf-connecting-ip') || 'local';

/** Limitador best-effort em memória (por isolate): `max` eventos por `windowMs` para uma chave. */
export function makeLimiter(windowMs) {
  const hits = new Map();
  return (key, max) => {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    hits.set(key, arr);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
    return arr.length > max;
  };
}

export async function sha256Hex(str) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Comparação em tempo (quase) constante de strings do mesmo tamanho. */
export function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function readJson(request, maxBytes) {
  const len = parseInt(request.headers.get('content-length') || '0', 10);
  if (len > maxBytes) return { error: 'too_large' };
  const text = await request.text();
  if (text.length > maxBytes) return { error: 'too_large' };
  try { return { body: JSON.parse(text) }; } catch { return { error: 'bad_json' }; }
}
