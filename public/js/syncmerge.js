// Mesclagem de estados de sincronização (pura e testável).
// Estado: { projects: Project[], tombstones: { [id]: deletedAtMs } }. Regra: vence a versão mais recente (updatedAt) de
// cada livro; uma exclusão (tombstone) vence qualquer versão do livro igual ou mais antiga que ela.
const PRUNE_MS = 90 * 24 * 3600 * 1000;

export const stripForSync = (p) => ({ ...p, chapters: (p.chapters || []).map((c) => ({ ...c, prev: '' })) });

export function mergeStates(local, remote, now = Date.now()) {
  const tomb = { ...(local.tombstones || {}) };
  for (const [id, t] of Object.entries(remote.tombstones || {})) tomb[id] = Math.max(tomb[id] || 0, Number(t) || 0);
  for (const id of Object.keys(tomb)) if (now - tomb[id] > PRUNE_MS) delete tomb[id];

  const best = new Map();
  const consider = (p) => { const cur = best.get(p.id); if (!cur || p.updatedAt > cur.updatedAt) best.set(p.id, p); };
  (local.projects || []).forEach(consider);   // em empate, a versão local permanece
  (remote.projects || []).forEach(consider);
  for (const [id, p] of best) if ((tomb[id] || 0) >= p.updatedAt) best.delete(id);

  const localById = new Map((local.projects || []).map((p) => [p.id, p]));
  const changes = { added: [], updated: [], removed: [] };
  for (const [id, p] of best) {
    const l = localById.get(id);
    if (!l) changes.added.push(id); else if (l !== p) changes.updated.push(id);
  }
  for (const id of localById.keys()) if (!best.has(id)) changes.removed.push(id);
  return { projects: [...best.values()], tombstones: tomb, changes };
}

/** O estado remoto já equivale ao mesclado? (se não, é preciso enviar) */
export function remoteIsCurrent(merged, remote) {
  const r = new Map((remote.projects || []).map((p) => [p.id, p.updatedAt]));
  if (merged.projects.length !== r.size) return false;
  for (const p of merged.projects) if (r.get(p.id) !== p.updatedAt) return false;
  const rt = remote.tombstones || {};
  for (const [id, t] of Object.entries(merged.tombstones)) if ((rt[id] || 0) < t) return false;
  return true;
}
