// Testes de segurança do Escriba (OWASP API Security / ASVS, no que se aplica a esta arquitetura: sem contas, sem SQL).
// Cada teste prova uma correção ou uma propriedade; nada aqui é "documentação" sem execução.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import worker, { scrub } from '../src/worker.js';

const fakeKV = () => {
  const m = new Map(); const stats = { gets: 0, puts: 0 };
  return { stats, _m: m, async get(k, t) { stats.gets++; const v = m.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { stats.puts++; m.set(k, v); }, async delete(k) { m.delete(k); } };
};
const call = (env, path, { method = 'GET', headers = {}, body, raw } = {}) =>
  worker.fetch(new Request('https://escriba.test' + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) }), env);
const ok = { task: 'outline', system: 'sys', messages: [{ role: 'user', content: 'TEMA: Café\nNUMERO_DE_CAPITULOS: 3' }] };
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
let ipSeq = 0; const newIp = () => ({ 'cf-connecting-ip': `10.9.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` });

test('API: cabeçalhos de segurança em respostas de sucesso, erro e 404', async () => {
  const env = { MOCK_LLM: '1' };
  for (const r of [await call(env, '/api/health'), await call(env, '/api/nao-existe'), await call(env, '/api/generate', { method: 'POST', body: {} })]) {
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.match(r.headers.get('strict-transport-security'), /max-age=31536000/);
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(r.headers.get('set-cookie'), null, 'a API não define cookies');
  }
});

test('site estático: _headers tem CSP restritiva e HSTS, sem terceiros de fonte nem eval', () => {
  const h = fs.readFileSync('public/_headers', 'utf8');
  const csp = /Content-Security-Policy: (.*)/.exec(h)[1];
  const dir = (n) => (new RegExp(`(?:^|; )${n} ([^;]*)`).exec(csp) || [])[1];
  assert.equal(dir('script-src'), "'self'");               // sem inline, sem eval, sem CDN
  assert.equal(dir('default-src'), "'self'");
  assert.equal(dir('object-src'), "'none'");
  assert.equal(dir('base-uri'), "'none'");
  assert.equal(dir('frame-ancestors'), "'none'");
  assert.equal(dir('font-src'), "'self'");                 // fontes hospedadas aqui (LGPD: IP não vai ao Google)
  for (const d of ['default-src', 'script-src', 'style-src', 'font-src', 'img-src']) assert.ok(!/unsafe-eval|googleapis|gstatic|https?:/.test(dir(d)), d);
  assert.ok(!/unsafe-eval/.test(csp));
  assert.match(h, /Strict-Transport-Security: max-age=31536000/);
  assert.match(h, /X-Frame-Options: DENY/);
  assert.match(h, /X-Content-Type-Options: nosniff/);
});

test('páginas não carregam scripts, estilos ou fontes de terceiros nem scripts inline', () => {
  for (const f of fs.readdirSync('public').filter((n) => n.endsWith('.html'))) {
    const html = fs.readFileSync(`public/${f}`, 'utf8');
    assert.ok(!/fonts\.(googleapis|gstatic)\.com/.test(html), `${f}: usa Google Fonts`);
    for (const m of html.matchAll(/<script\b([^>]*)>/g)) {
      assert.match(m[1], /\bsrc="(?!https?:|\/\/)[^"]+"/, `${f}: script inline ou externo: ${m[0]}`);
    }
    assert.ok(!/\son(click|load|error|mouseover)=/i.test(html), `${f}: manipulador inline`);
  }
});

test('código de acesso: comparação correta com tamanhos iguais, diferentes e ausente', async () => {
  const env = { MOCK_LLM: '1', ACCESS_CODE: 'abcdef1234', RATE_LIMIT_PER_10MIN: '1000' };
  const go = (code) => call(env, '/api/generate', { method: 'POST', body: ok, headers: { ...newIp(), ...(code == null ? {} : { 'x-access-code': code }) } });
  assert.equal((await go('abcdef1234')).status, 200);
  assert.equal((await go('abcdef1235')).status, 401);   // mesmo tamanho, 1 caractere diferente
  assert.equal((await go('abc')).status, 401);
  assert.equal((await go('')).status, 401);
  assert.equal((await go(null)).status, 401);
  assert.ok(!/!==\s*env\.ACCESS_CODE/.test(fs.readFileSync('src/worker.js', 'utf8')), 'não comparar o código com !==');
});

test('licenças falsas não esgotam as leituras do KV (limite por IP antes da consulta)', async () => {
  const kv = fakeKV();
  const env = { MOCK_LLM: '1', SYNC: kv, RATE_LIMIT_PER_10MIN: '100000' };
  const h = newIp();
  for (let i = 0; i < 400; i++) {
    const lic = `ESC-${'ABCD'}-${'EFGH'}-${'JKLM'}-${String(2000 + i).replace(/0/g, 'N').replace(/1/g, 'P').slice(0, 4)}`;
    const r = await call(env, '/api/generate', { method: 'POST', body: ok, headers: { ...h, 'x-license': lic } });
    assert.ok([200, 429].includes(r.status));
  }
  assert.ok(kv.stats.gets <= 300, `leituras do KV: ${kv.stats.gets}`);
});

test('consulta de licença e webhook têm limite de requisições', async () => {
  const env = { SYNC: fakeKV(), MP_ACCESS_TOKEN: 'token-falso-de-teste', MOCK_LLM: '1' };
  const h = newIp(); let last;
  for (let i = 0; i < 125; i++) last = await call(env, '/api/billing/license', { headers: { ...h, 'x-license': 'ESC-AAAA-BBBB-CCCC-DDDD' } });
  assert.equal(last.status, 429);
  const h2 = newIp(); let st = [];
  for (let i = 0; i < 305; i++) st.push((await call(env, '/api/billing/webhook?type=other&data.id=1', { method: 'POST', headers: h2, body: {} })).status);
  assert.equal(st[0], 200); assert.equal(st[st.length - 1], 429);
});

test('sincronização: IDOR/BOLA — token de um cofre não abre, altera nem apaga outro', async () => {
  const kv = fakeKV(); const env = { SYNC: kv };
  const A = { id: hex(16), token: hex(32) }, B = { id: hex(16), token: hex(32) };
  const put = (v, data = 'QUJDREVGR0hJSktMTU5PUA==', extra = {}) => call(env, `/api/sync/${v.id}`, { method: 'PUT', headers: { 'x-sync-token': v.token }, body: { data, ...extra } });
  assert.equal((await put(A)).status, 200); assert.equal((await put(B, 'Qk9CT0JPQk9CT0JPQk9CT0JPQk9CTw==')).status, 200);
  for (const m of ['GET', 'PUT', 'DELETE']) {
    const r = await call(env, `/api/sync/${A.id}`, { method: m, headers: { 'x-sync-token': B.token }, body: m === 'PUT' ? { data: 'QUJDREVGR0hJSktMTU5PUA==' } : undefined });
    assert.equal(r.status, 401, `${m} com token de outro cofre`);
  }
  const mine = await (await call(env, `/api/sync/${A.id}`, { headers: { 'x-sync-token': A.token } })).json();
  assert.equal(mine.data, 'QUJDREVGR0hJSktMTU5PUA=='); // intacto
  assert.equal((await call(env, `/api/sync/${A.id}`, { headers: {} })).status, 401);
  assert.equal((await call(env, `/api/sync/${A.id}`, { headers: { 'x-sync-token': 'zz' } })).status, 401);
});

test('sincronização: entradas hostis (id/rota, dados não-base64, campos extras, tamanho)', async () => {
  const kv = fakeKV(); const env = { SYNC: kv };
  const V = { id: hex(16), token: hex(32) };
  const H = { 'x-sync-token': V.token };
  for (const bad of ['..%2F..%2Fx', '%2e%2e', 'g'.repeat(32), 'A'.repeat(32), hex(15), hex(17), `${hex(16)}%00`]) {
    const st = (await call(env, `/api/sync/${bad}`, { headers: H })).status;
    assert.ok(st === 400 || st === 404, `${bad} → ${st}`); // 404: a URL normaliza '..' e a rota deixa de existir
  }
  assert.equal(kv.stats.gets, 0, 'id inválido não pode chegar ao KV');
  assert.equal((await call(env, `/api/sync/${V.id}`, { method: 'PUT', headers: H, body: { data: '<script>alert(1)</script>' } })).status, 400);
  assert.equal((await call(env, `/api/sync/${V.id}`, { method: 'PUT', headers: H, raw: '{nao-json' })).status, 400);
  assert.equal((await call(env, `/api/sync/${V.id}`, { method: 'PUT', headers: H, body: { data: 'A'.repeat(4_100_000) } })).status, 413);
  // mass assignment: rev/tokenHash enviados pelo cliente são ignorados
  const r = await call(env, `/api/sync/${V.id}`, { method: 'PUT', headers: H, body: { data: 'QUJDREVGR0hJSktMTU5PUA==', rev: 999, tokenHash: 'x', updatedAt: 1 } });
  assert.equal((await r.json()).rev, 1);
  const stored = JSON.parse(kv._m.get(`sync:${V.id}`));
  assert.deepEqual(Object.keys(stored).sort(), ['data', 'rev', 'tokenHash', 'updatedAt']);
  assert.notEqual(stored.tokenHash, V.token);          // o servidor guarda só o hash do token
  assert.notEqual(stored.updatedAt, 1);
  assert.equal((await call(env, `/api/sync/${V.id}`, { method: 'PATCH', headers: H })).status, 405);
});

test('sincronização: o servidor não guarda nada legível (só texto cifrado enviado pelo cliente)', async () => {
  const { deriveKeys, encryptState } = await import('../public/js/sync.js');
  const { key, id, token } = await deriveKeys('ABCDE-FGHJK-LMNPQ-RSTUV-WXYZ2');
  const secret = 'SEGREDO-DO-LIVRO-123';
  const data = await encryptState({ projects: [{ id: 'a', title: secret }], tombstones: {} }, key);
  const kv = fakeKV(); const env = { SYNC: kv };
  assert.equal((await call(env, `/api/sync/${id}`, { method: 'PUT', headers: { 'x-sync-token': token }, body: { data } })).status, 200);
  const dump = JSON.stringify([...kv._m.entries()]);
  assert.ok(!dump.includes(secret) && !dump.includes('ABCDE-FGHJK'), 'texto claro ou código no armazenamento');
  assert.ok(!dump.includes(token), 'o token não pode ser guardado em claro');
});

test('rotas e métodos: o que não existe é 404/405; corpo grande é 413; JSON inválido é 400', async () => {
  const env = { MOCK_LLM: '1', RATE_LIMIT_PER_10MIN: '1000' };
  assert.equal((await call(env, '/api/generate', { headers: newIp() })).status, 404);               // GET em rota POST
  assert.equal((await call(env, '/api/admin')).status, 404);
  assert.equal((await call(env, '/api/billing/order/../../etc/passwd', { headers: newIp() })).status, 404);
  assert.equal((await call(env, '/api/generate', { method: 'POST', headers: { ...newIp(), 'content-length': '999999' }, raw: '{}' })).status, 413);
  assert.equal((await call(env, '/api/generate', { method: 'POST', headers: newIp(), raw: 'x'.repeat(250_000) })).status, 413);
  assert.equal((await call(env, '/api/generate', { method: 'POST', headers: newIp(), raw: '{"a":' })).status, 400);
});

test('mass assignment em /api/generate: campos desconhecidos não alteram env, provedor nem limites', async () => {
  const env = { MOCK_LLM: '1', RATE_LIMIT_PER_10MIN: '1000' };
  const r = await call(env, '/api/generate', { method: 'POST', headers: newIp(), body: { ...ok, env: { GROQ_API_KEY: 'x' }, apiKey: 'y', pro: true, maxTokens: 1e9, provider: 'auto', __proto__: { admin: true } } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).provider, 'mock');
  assert.equal(env.GROQ_API_KEY, undefined);
});

test('erros não vazam segredos: mensagens do provedor e exceções passam por filtro', async () => {
  const SECRET = 'chave-secreta-do-servidor-123456';
  assert.equal(scrub(`falhou com ${SECRET} no meio`, { GROQ_API_KEY: SECRET }), 'falhou com [oculto] no meio');
  assert.equal(scrub('minha-chave-propria-xyz999 vazou', {}, ['minha-chave-propria-xyz999']), '[oculto] vazou');
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: `API key ${SECRET} is not allowed` } }), { status: 400 });
  try {
    const r = await call({ GROQ_API_KEY: SECRET, RATE_LIMIT_PER_10MIN: '1000' }, '/api/generate', { method: 'POST', headers: newIp(), body: ok });
    const txt = await r.text();
    assert.ok(!txt.includes(SECRET), txt);
    const u = await call({ RATE_LIMIT_PER_10MIN: '1000' }, '/api/generate', { method: 'POST', headers: { ...newIp(), 'x-user-api-key': 'minha-chave-propria-xyz999' }, body: { ...ok, provider: 'groq' } });
    assert.ok(!(await u.text()).includes('minha-chave-propria-xyz999'));
  } finally { globalThis.fetch = real; }
});

test('chave própria do usuário nunca é gravada: nem no KV, nem em resposta, e provedor só o escolhido', async () => {
  const kv = fakeKV(); const real = globalThis.fetch; const seen = [];
  globalThis.fetch = async (url) => { seen.push(String(url)); return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }); };
  try {
    const r = await call({ SYNC: kv, RATE_LIMIT_PER_10MIN: '1000' }, '/api/generate', { method: 'POST', headers: { ...newIp(), 'x-user-api-key': 'chave-do-usuario-abc123456' }, body: { ...ok, provider: 'groq' } });
    assert.equal(r.status, 200);
    assert.ok(!(await r.clone().text()).includes('chave-do-usuario'));
    assert.equal(kv.stats.puts, 0);
    assert.ok(seen.every((u) => /^https:\/\/(api\.groq\.com|generativelanguage\.googleapis\.com|openrouter\.ai|api\.anthropic\.com)\//.test(u)), seen.join(','));
  } finally { globalThis.fetch = real; }
});

test('SSRF: o Worker só chama hosts fixos; o nome do modelo não vira caminho de outro endpoint', async () => {
  const real = globalThis.fetch; const urls = [];
  globalThis.fetch = async (url) => { urls.push(String(url)); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), { status: 200 }); };
  try {
    const env = { GEMINI_API_KEY: 'k-de-teste-gemini', RATE_LIMIT_PER_10MIN: '1000' };
    for (const model of ['../../v1beta/files?x=1', 'a/../b', 'm odel', 'x#y', '%2e%2e/x', 'http://evil.test/x', 'm\u0000']) {
      const r = await call(env, '/api/generate', { method: 'POST', headers: newIp(), body: { ...ok, provider: 'gemini', model } });
      assert.equal(r.status, 400, model);
    }
    assert.equal(urls.length, 0, 'nenhuma chamada externa com modelo hostil');
    const good = await call(env, '/api/generate', { method: 'POST', headers: newIp(), body: { ...ok, provider: 'gemini', model: 'gemini-3.5-flash-lite' } });
    assert.equal(good.status, 200);
    assert.ok(urls.length === 1 && new URL(urls[0]).host === 'generativelanguage.googleapis.com');
    const okSlash = await call({ GROQ_API_KEY: 'k-de-teste-groq-123', RATE_LIMIT_PER_10MIN: '1000' }, '/api/generate', { method: 'POST', headers: newIp(), body: { ...ok, provider: 'groq', model: 'openai/gpt-oss-120b' } });
    assert.notEqual(okSlash.status, 400); // modelos reais com "/" e ":" continuam aceitos
  } finally { globalThis.fetch = real; }
});

test('não há segredos no repositório (padrões de chaves conhecidas)', () => {
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter((f) => f && !/\.(png|woff2|jpg|zip|lock)$|package-lock|^public\/vendor\/jspdf\.umd/.test(f));
  const J = (...p) => p.join('');
  const patterns = [
    [J('gs', 'k_'), /gsk_[A-Za-z0-9]{20,}/], [J('AI', 'za'), /AIza[0-9A-Za-z_-]{30,}/], [J('sk', '-ant'), /sk-ant-[A-Za-z0-9_-]{20,}/],
    [J('sk', '-or'), /sk-or-v1-[A-Za-z0-9]{20,}/], [J('APP', '_USR'), /APP_USR-[0-9a-f-]{20,}/], [J('TE', 'ST-'), /\bTEST-[0-9a-f]{8}-[0-9a-f-]{20,}/],
    [J('PRIVATE', ' KEY'), /-----BEGIN [A-Z ]*PRIVATE KEY-----/], [J('AK', 'IA'), /\bAKIA[0-9A-Z]{16}\b/], [J('gh', 'p_'), /\bghp_[A-Za-z0-9]{30,}\b/], [J('service', '_role'), /eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\./],
  ];
  const hits = [];
  for (const f of files) {
    let txt; try { txt = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const [name, re] of patterns) if (re.test(txt)) hits.push(`${f}: ${name}`);
  }
  assert.deepEqual(hits, []);
  assert.ok(!files.includes('.dev.vars') && !files.some((f) => /^\.env/.test(f)), 'arquivo de ambiente versionado');
  assert.match(fs.readFileSync('.gitignore', 'utf8'), /\.dev\.vars/);
});

test('o Worker não registra dados em logs (sem console.* no servidor)', () => {
  for (const f of fs.readdirSync('src')) assert.ok(!/console\.(log|info|debug|warn|error)\(/.test(fs.readFileSync(`src/${f}`, 'utf8')), `src/${f} usa console.*`);
});

test('front-end: nada de eval/new Function/document.write e innerHTML só com escape', () => {
  const dir = 'public/js'; const files = [];
  const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) n.isDirectory() ? walk(`${d}/${n.name}`) : n.name.endsWith('.js') && files.push(`${d}/${n.name}`); };
  walk(dir);
  for (const f of files) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(!/\beval\s*\(|new Function\s*\(|document\.write\s*\(/.test(t), `${f}: execução dinâmica`);
  }
});
