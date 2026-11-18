// Sincronização entre dispositivos, sem conta: o "código de sincronização" gera (via PBKDF2) uma chave AES-GCM que nunca
// sai do navegador e um identificador + token que o servidor usa só para guardar/entregar o blob cifrado.
import { mergeStates, remoteIsCurrent, stripForSync } from './syncmerge.js';
import * as store from './store.js';

const enc = new TextEncoder();
const dec = new TextDecoder();
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 símbolos, sem 0/O/1/I
const ITER = 150_000;
const cfg = () => globalThis.ESCRIBA_CONFIG || {};
const apiBase = () => String(cfg().apiBase || '').replace(/\/+$/, '');

const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_'); };
const unb64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sha = async (parts) => new Uint8Array(await crypto.subtle.digest('SHA-256', parts));

/** Gera um código forte: 25 símbolos de um alfabeto de 32 (125 bits), em grupos de 5. */
export function generateCode() {
  const r = crypto.getRandomValues(new Uint8Array(25));
  const s = [...r].map((b) => ALPHABET[b % 32]).join('');
  return s.match(/.{5}/g).join('-');
}

/** Códigos no formato gerado são normalizados (maiúsculas, sem hífens/espaços); frases livres só passam por trim. */
export function normalizeCode(input) {
  const raw = String(input || '').trim();
  const compact = raw.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z2-9]{25}$/.test(compact) ? compact.match(/.{5}/g).join('-') : raw;
}

export async function deriveKeys(code) {
  const base = await crypto.subtle.importKey('raw', enc.encode(normalizeCode(code)), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('escriba-sync-v1'), iterations: ITER }, base, 512));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const auth = bits.slice(32);
  const id = hex(await sha(new Uint8Array([...enc.encode('id:'), ...auth]))).slice(0, 32);
  const token = hex(await sha(new Uint8Array([...enc.encode('token:'), ...auth])));
  return { key, id, token };
}

async function gzip(u8) {
  if (typeof CompressionStream === 'undefined') return null;
  const s = new Blob([u8]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function gunzip(u8) {
  const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** Estado → texto cifrado (base64url). Formato: iv(12) | AES-GCM( flag(1) | dados ), flag 1 = gzip. */
export async function encryptState(state, key) {
  const raw = enc.encode(JSON.stringify(state));
  const z = await gzip(raw);
  const body = new Uint8Array((z ? z.length : raw.length) + 1);
  body[0] = z ? 1 : 0; body.set(z || raw, 1);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, body));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return b64(out);
}
export async function decryptState(text, key) {
  const all = unb64(text);
  let plain;
  try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12))); }
  catch { throw new SyncError('Não foi possível decifrar os dados: o código de sincronização está incorreto.', 'bad_code'); }
  const body = plain[0] === 1 ? await gunzip(plain.slice(1)) : plain.slice(1);
  return JSON.parse(dec.decode(body));
}

export class SyncError extends Error { constructor(m, code = 'sync') { super(m); this.code = code; } }

async function call(method, id, token, body) {
  let r;
  try {
    r = await fetch(`${apiBase()}/api/sync/${id}`, { method, headers: { 'x-sync-token': token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new SyncError('Sem conexão com o servidor de sincronização.', 'network'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 404 && method === 'GET') return { status: 404 };
  if (r.status === 409) return { status: 409, rev: j.rev };
  if (!r.ok) throw new SyncError(j?.error?.message || `Erro ${r.status} na sincronização.`, j?.error?.code || 'sync');
  return { status: r.status, ...j };
}

/**
 * Sincroniza: baixa o estado remoto, mescla com o local, aplica no navegador e envia se algo mudou.
 * `storeApi` é injetável para testes. Retorna { added, updated, removed, pushed, rev }.
 */
export async function syncNow(code, storeApi = store) {
  const { key, id, token } = await deriveKeys(code);
  for (let attempt = 0; attempt < 3; attempt++) {
    const got = await call('GET', id, token);
    const remote = got.status === 404 ? { projects: [], tombstones: {} } : await decryptState(got.data, key);
    const local = storeApi.syncSnapshot();
    const merged = mergeStates(local, remote);
    const { changes } = merged;
    if (changes.added.length || changes.updated.length || changes.removed.length) storeApi.applySync(merged);
    let rev = got.rev || 0, pushed = false;
    if (got.status === 404 ? merged.projects.length > 0 || Object.keys(merged.tombstones).length > 0 : !remoteIsCurrent(merged, remote)) {
      const data = await encryptState({ v: 1, projects: merged.projects.map(stripForSync), tombstones: merged.tombstones }, key);
      const put = await call('PUT', id, token, { data, ...(got.status === 404 ? {} : { ifRev: got.rev }) });
      if (put.status === 409) continue; // outro aparelho gravou no meio: tenta de novo
      rev = put.rev; pushed = true;
    }
    return { added: changes.added.length, updated: changes.updated.length, removed: changes.removed.length, pushed, rev };
  }
  throw new SyncError('Os dados mudaram várias vezes durante a sincronização. Tente de novo.', 'conflict');
}

/** Existe uma cópia na nuvem para este código? (usado ao conectar um aparelho, para pegar código digitado errado) */
export async function remoteExists(code) {
  const { id, token } = await deriveKeys(code);
  return (await call('GET', id, token)).status !== 404;
}

export async function deleteRemote(code) {
  const { id, token } = await deriveKeys(code);
  await call('DELETE', id, token);
}
