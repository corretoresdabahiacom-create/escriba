// Persistência local (localStorage) — os livros ficam no navegador do autor, sem cadastro.
// Tudo envolto em try/catch: o storage pode estar bloqueado, cheio ou vazio (aba anônima).
import { clampStr } from './parse.js';
import { normalizeCover, DEFAULT_COVER } from './cover.js';
import { DEFAULT_EXTRAS, DEFAULT_LAYOUT, sanitizeExtras, sanitizeLayout } from './layout.js';

const PKEY = 'escriba.v1.projects';
const SKEY = 'escriba.v1.settings';
const AKEY = 'escriba.v1.apikey';

const TKEY = 'escriba.v1.tombstones';
const mem = { projects: null, settings: null, apiKey: '', fp: new Map(), tombs: null };

const read = (store, key) => { try { return store.getItem(key); } catch { return null; } };
const write = (store, key, v) => { try { store.setItem(key, v); return true; } catch { return false; } };

export const uid = () => (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

export const DEFAULT_BRIEF = { tema: '', publico: 'Empreendedores iniciantes', tom: 'Direto e prático', idioma: 'pt-BR', autor: '', tamanho: 'medio', numCapitulos: 8, observacoes: '' };

function sanitizeReview(r) {
  if (!r || typeof r !== 'object') return null;
  const s = (v, n) => clampStr(v, n);
  return {
    at: Number(r.at) || Date.now(),
    overall: s(r.overall, 600),
    strengths: (Array.isArray(r.strengths) ? r.strengths : []).slice(0, 4).map((v) => s(v, 200)).filter(Boolean),
    issues: (Array.isArray(r.issues) ? r.issues : []).slice(0, 10).map((i) => ({
      chapter: Math.max(0, Math.min(30, parseInt(i?.chapter, 10) || 0)), type: s(i?.type, 24), note: s(i?.note, 300), fix: s(i?.fix, 300),
    })).filter((i) => i.note),
  };
}

export function newProject(brief = {}) {
  const now = Date.now();
  return { id: uid(), createdAt: now, updatedAt: now, brief: { ...DEFAULT_BRIEF, ...brief }, title: '', subtitle: '', chapters: [], cover: { ...DEFAULT_COVER }, kdp: null, sales: null, review: null, extras: { ...DEFAULT_EXTRAS }, layout: { ...DEFAULT_LAYOUT }, step: 'brief' };
}

export const newChapter = (title = '', summary = '') => ({ id: uid(), title, summary, text: '', resumo: '', prev: '' });

/** Sanitiza um projeto vindo do storage/backup (tipos, limites) — nunca confia no JSON importado. */
export function sanitizeProject(p) {
  if (!p || typeof p !== 'object') return null;
  const s = (v, n) => String(v ?? '').slice(0, n);
  const b = p.brief || {};
  return {
    id: s(p.id || uid(), 60),
    createdAt: Number(p.createdAt) || Date.now(),
    updatedAt: Number(p.updatedAt) || Date.now(),
    brief: {
      tema: s(b.tema, 500), publico: s(b.publico, 120) || DEFAULT_BRIEF.publico, tom: s(b.tom, 120) || DEFAULT_BRIEF.tom,
      idioma: ['pt-BR', 'en', 'es'].includes(b.idioma) ? b.idioma : 'pt-BR', autor: s(b.autor, 80),
      tamanho: ['curto', 'medio', 'longo'].includes(b.tamanho) ? b.tamanho : 'medio',
      numCapitulos: Math.min(20, Math.max(3, parseInt(b.numCapitulos, 10) || 8)), observacoes: s(b.observacoes, 800),
    },
    title: clampStr(p.title, 140), subtitle: clampStr(p.subtitle, 200),
    chapters: (Array.isArray(p.chapters) ? p.chapters : []).slice(0, 30).map((c) => ({
      id: s(c?.id || uid(), 60), title: clampStr(c?.title, 140, 'Capítulo'), summary: clampStr(c?.summary, 500),
      text: s(c?.text, 60000), resumo: s(c?.resumo, 600), prev: s(c?.prev, 60000),
    })),
    cover: normalizeCover(p.cover),
    kdp: p.kdp && typeof p.kdp === 'object' ? p.kdp : null,
    sales: p.sales && typeof p.sales === 'object' ? p.sales : null,
    review: sanitizeReview(p.review), extras: sanitizeExtras(p.extras), layout: sanitizeLayout(p.layout),
    step: ['brief', 'outline', 'chapters', 'review', 'cover', 'sell', 'export'].includes(p.step) ? p.step : 'brief',
  };
}

const fingerprint = (p) => JSON.stringify({ ...p, updatedAt: 0, step: 0 });

function loadAll() {
  if (mem.projects) return mem.projects;
  let list = [];
  try { const raw = read(localStorage, PKEY); if (raw) list = JSON.parse(raw); } catch { list = []; }
  mem.projects = (Array.isArray(list) ? list : []).map(sanitizeProject).filter(Boolean);
  mem.projects.forEach((p) => mem.fp.set(p.id, fingerprint(p)));
  return mem.projects;
}
function persist() {
  const ok = write(localStorage, PKEY, JSON.stringify(mem.projects));
  return ok;
}

export const listProjects = () => [...loadAll()].sort((a, b) => b.updatedAt - a.updatedAt);
export const getProject = (id) => loadAll().find((p) => p.id === id) || null;

/** @returns {boolean} false se não foi possível gravar (storage cheio/bloqueado) */
export function saveProject(p) {
  const all = loadAll();
  // updatedAt só avança quando o CONTEÚDO muda (abrir/navegar não conta): evita sobrescrever outro aparelho na sincronização
  const fp = fingerprint(p);
  if (mem.fp.get(p.id) !== fp) { p.updatedAt = Date.now(); mem.fp.set(p.id, fp); }
  const i = all.findIndex((x) => x.id === p.id);
  if (i >= 0) all[i] = p; else all.push(p);
  return persist();
}
const tombs = () => {
  if (!mem.tombs) { try { const t = JSON.parse(read(localStorage, TKEY) || '{}'); mem.tombs = t && typeof t === 'object' ? t : {}; } catch { mem.tombs = {}; } }
  return mem.tombs;
};
export function deleteProject(id) {
  mem.projects = loadAll().filter((p) => p.id !== id);
  mem.fp.delete(id);
  tombs()[id] = Date.now(); write(localStorage, TKEY, JSON.stringify(mem.tombs));
  persist();
}

/** Estado completo para sincronização. */
export const syncSnapshot = () => ({ projects: loadAll().map((p) => ({ ...p })), tombstones: { ...tombs() } });
/** Aplica um estado mesclado (já sanitizando: nunca confia nos dados remotos). */
export function applySync({ projects, tombstones }) {
  const clean = (projects || []).map((p) => { const c = sanitizeProject(p); if (c) c.updatedAt = Number(p.updatedAt) || c.updatedAt; return c; }).filter(Boolean);
  const localById = new Map(loadAll().map((p) => [p.id, p]));
  // preserva o "desfazer" local quando a versão local é a vencedora
  mem.projects = clean.map((p) => { const l = localById.get(p.id); return l && l.updatedAt === p.updatedAt ? l : p; });
  mem.fp.clear(); mem.projects.forEach((p) => mem.fp.set(p.id, fingerprint(p)));
  mem.tombs = { ...(tombstones || {}) }; write(localStorage, TKEY, JSON.stringify(mem.tombs));
  persist();
}

export function exportBackup() {
  return JSON.stringify({ app: 'escriba', version: 1, exportedAt: new Date().toISOString(), projects: loadAll() }, null, 1);
}
/** Importa backup (ou um único projeto). Retorna quantidade importada. */
export function importBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Arquivo inválido: não é JSON.'); }
  const arr = Array.isArray(data?.projects) ? data.projects : data?.brief ? [data] : null;
  if (!arr) throw new Error('Arquivo não parece ser um backup do Escriba.');
  let n = 0;
  for (const raw of arr) {
    const p = sanitizeProject(raw); if (!p) continue;
    const all = loadAll();
    if (all.some((x) => x.id === p.id) || tombs()[p.id]) p.id = uid(); // nunca sobrescreve nem ressuscita excluídos
    all.push(p); n++;
  }
  persist();
  return n;
}

// ── Configurações (provedor, modelo, chave própria)
export const DEFAULT_SETTINGS = { provider: 'auto', model: '', accessCode: '', rememberKey: false };
export function getSettings() {
  if (!mem.settings) {
    let s = {}; try { s = JSON.parse(read(localStorage, SKEY) || '{}'); } catch { /* usa padrão */ }
    mem.settings = { ...DEFAULT_SETTINGS, ...s };
  }
  const apiKey = read(sessionStorage, AKEY) || read(localStorage, AKEY) || mem.apiKey || '';
  return { ...mem.settings, apiKey, license: getLicense() };
}
export function saveSettings({ apiKey, ...rest }) {
  mem.settings = { ...DEFAULT_SETTINGS, ...rest };
  write(localStorage, SKEY, JSON.stringify(mem.settings));
  mem.apiKey = apiKey || '';
  try { sessionStorage.removeItem(AKEY); localStorage.removeItem(AKEY); } catch { /* ok */ }
  if (apiKey) write(rest.rememberKey ? localStorage : sessionStorage, AKEY, apiKey); // por padrão só na sessão
}

export const projectStats = (p) => {
  const words = p.chapters.reduce((n, c) => n + (c.text.match(/\S+/g) || []).length, 0);
  const done = p.chapters.filter((c) => c.text.trim()).length;
  return { words, done, total: p.chapters.length };
};

// ── Sincronização e licença (guardadas só neste navegador)
const YKEY = 'escriba.v1.sync';
const LKEY = 'escriba.v1.license';
export function getSyncCfg() { try { const j = JSON.parse(read(localStorage, YKEY) || 'null'); return j && typeof j.code === 'string' && j.code ? { code: j.code, last: Number(j.last) || 0 } : null; } catch { return null; } }
export function saveSyncCfg(c) { if (!c) { try { localStorage.removeItem(YKEY); } catch { /* ignora */ } return; } write(localStorage, YKEY, JSON.stringify({ code: String(c.code).slice(0, 200), last: Number(c.last) || 0 })); }
export function getLicense() { const v = read(localStorage, LKEY); return v && /^ESC(-[A-Z2-9]{4}){4}$/.test(v) ? v : ''; }
export function saveLicense(k) { if (!k) { try { localStorage.removeItem(LKEY); } catch { /* ignora */ } return; } write(localStorage, LKEY, k); }
