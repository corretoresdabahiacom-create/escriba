import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { mergeStates, remoteIsCurrent } from '../public/js/syncmerge.js';
import { generateCode, normalizeCode, deriveKeys, encryptState, decryptState, syncNow, deleteRemote } from '../public/js/sync.js';

const P = (id, updatedAt, title = id) => ({ id, updatedAt, title, chapters: [{ title: 'c', text: 'texto ' + id, prev: 'antigo' }] });
const S = (projects = [], tombstones = {}) => ({ projects, tombstones });

test('merge: vence a versão mais recente de cada livro e preserva os dois lados', () => {
  const m = mergeStates(S([P('a', 10, 'local'), P('b', 5)]), S([P('a', 20, 'remoto'), P('c', 1)]), 1000);
  const by = Object.fromEntries(m.projects.map((p) => [p.id, p]));
  assert.equal(by.a.title, 'remoto'); assert.ok(by.b && by.c);
  assert.deepEqual([m.changes.added, m.changes.updated, m.changes.removed], [['c'], ['a'], []]);
  assert.equal(mergeStates(S([P('a', 10, 'local')]), S([P('a', 10, 'remoto')])).projects[0].title, 'local'); // empate: local
});

test('merge: exclusões (tombstones) vencem versões antigas, mas não edições posteriores', () => {
  const del = mergeStates(S([P('a', 10)]), S([], { a: 15 }), 100);
  assert.equal(del.projects.length, 0); assert.deepEqual(del.changes.removed, ['a']);
  const kept = mergeStates(S([P('a', 20)]), S([], { a: 15 }), 100);
  assert.equal(kept.projects.length, 1);
  assert.deepEqual(mergeStates(S(), S([], { x: 1 }), 1 + 91 * 24 * 3600 * 1000).tombstones, {}); // poda após 90 dias
});

test('remoteIsCurrent detecta quando é preciso enviar', () => {
  const m = mergeStates(S([P('a', 10)]), S([P('a', 10)]), 100);
  assert.equal(remoteIsCurrent(m, S([P('a', 10)])), true);
  assert.equal(remoteIsCurrent(m, S([])), false);
  assert.equal(remoteIsCurrent(mergeStates(S([P('a', 12)]), S([P('a', 10)]), 100), S([P('a', 10)])), false);
});

test('código: formato, normalização e derivação estável', async () => {
  const c = generateCode();
  assert.match(c, /^([A-Z2-9]{5}-){4}[A-Z2-9]{5}$/);
  assert.equal(normalizeCode(c.toLowerCase().replace(/-/g, ' ')), c);
  const a = await deriveKeys(c), b = await deriveKeys(c.toLowerCase()), d = await deriveKeys(generateCode());
  assert.equal(a.id, b.id); assert.equal(a.token, b.token); assert.notEqual(a.id, d.id);
  assert.match(a.id, /^[a-f0-9]{32}$/); assert.match(a.token, /^[a-f0-9]{64}$/);
  assert.notEqual(a.id, a.token.slice(0, 32)); // o id não revela o token
});

test('criptografia: ida e volta, não vaza texto e código errado falha', async () => {
  const k1 = await deriveKeys('codigo-um-bem-longo'), k2 = await deriveKeys('codigo-dois-bem-longo');
  const state = { v: 1, projects: [P('a', 1, 'Segredo do livro')], tombstones: {} };
  const blob = await encryptState(state, k1.key);
  assert.ok(!Buffer.from(blob, 'base64').toString('latin1').includes('Segredo'));
  assert.deepEqual(await decryptState(blob, k1.key), state);
  await assert.rejects(decryptState(blob, k2.key), (e) => e.code === 'bad_code');
  assert.notEqual(blob, await encryptState(state, k1.key)); // IV aleatório
});

// ── servidor + dois "aparelhos" falsos conversando via o Worker real (KV em memória)
const fakeKV = () => { const m = new Map(); return { async get(k, t) { const v = m.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); }, _m: m }; };
const device = (projects = []) => {
  const st = { projects: projects.map((p) => ({ ...p })), tombstones: {} };
  return { st, syncSnapshot: () => ({ projects: st.projects.map((p) => ({ ...p })), tombstones: { ...st.tombstones } }), applySync: (m) => { st.projects = m.projects.map((p) => ({ ...p })); st.tombstones = { ...m.tombstones }; } };
};
function withServer(env, fn) {
  const real = globalThis.fetch;
  globalThis.ESCRIBA_CONFIG = { apiBase: 'https://escriba.test' };
  globalThis.fetch = (url, init) => worker.fetch(new Request(url, init), env);
  return fn().finally(() => { globalThis.fetch = real; });
}

test('sync de ponta a ponta entre dois aparelhos (criar, editar, excluir)', async () => {
  const env = { SYNC: fakeKV() };
  const code = generateCode();
  const A = device([P('livro1', 100, 'Meu livro')]);
  const B = device();
  await withServer(env, async () => {
    let r = await syncNow(code, A); assert.equal(r.pushed, true);
    r = await syncNow(code, B); assert.equal(r.added, 1); assert.equal(B.st.projects[0].title, 'Meu livro');
    assert.equal(B.st.projects[0].chapters[0].prev, ''); // "desfazer" não é sincronizado
    B.st.projects[0] = { ...B.st.projects[0], title: 'Editado no B', updatedAt: 200 };
    await syncNow(code, B);
    r = await syncNow(code, A); assert.equal(r.updated, 1); assert.equal(A.st.projects[0].title, 'Editado no B');
    r = await syncNow(code, A); assert.equal(r.pushed, false); assert.equal(r.added + r.updated + r.removed, 0); // idempotente
    A.st.projects = []; A.st.tombstones = { livro1: Date.now() };
    await syncNow(code, A); await syncNow(code, B);
    assert.equal(B.st.projects.length, 0, 'B ainda tem o livro');
    assert.ok(!JSON.stringify([...env.SYNC._m.values()]).includes('Editado no B')); // o servidor só guarda dados cifrados
    await deleteRemote(code);
    assert.equal(env.SYNC._m.size, 0, 'KV não esvaziou');
  });
});

test('servidor: token errado, id inválido, tamanho, conflito e sync desligado', async () => {
  const env = { SYNC: fakeKV() };
  const { id, token } = await deriveKeys(generateCode());
  const other = await deriveKeys(generateCode());
  const call = (method, path, headers = {}, body) => worker.fetch(new Request('https://escriba.test' + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) }), env);
  const data = 'A'.repeat(64);
  assert.equal((await call('PUT', `/api/sync/${id}`, { 'x-sync-token': token }, { data })).status, 200);
  assert.equal((await call('GET', `/api/sync/${id}`, { 'x-sync-token': other.token })).status, 401);
  assert.equal((await call('PUT', `/api/sync/${id}`, { 'x-sync-token': other.token }, { data })).status, 401);
  assert.equal((await call('GET', `/api/sync/${id}`)).status, 401);
  assert.equal((await call('GET', `/api/sync/xyz`, { 'x-sync-token': token })).status, 400);
  assert.equal((await call('PUT', `/api/sync/${id}`, { 'x-sync-token': token }, { data: 'inválido!' })).status, 400);
  assert.equal((await call('PUT', `/api/sync/${id}`, { 'x-sync-token': token }, { data: 'A'.repeat(4_000_100) })).status, 413);
  const conflict = await call('PUT', `/api/sync/${id}`, { 'x-sync-token': token }, { data, ifRev: 99 });
  assert.equal(conflict.status, 409); assert.equal((await conflict.json()).rev, 1);
  assert.equal((await call('PUT', `/api/sync/${id}`, { 'x-sync-token': token }, { data, ifRev: 1 })).status, 200);
  const off = await worker.fetch(new Request(`https://escriba.test/api/sync/${id}`, { headers: { 'x-sync-token': token } }), {});
  assert.equal(off.status, 503);
  const h = await (await worker.fetch(new Request('https://escriba.test/api/health'), env)).json();
  assert.equal(h.sync, true);
});
