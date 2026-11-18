// Opções de diagramação (compartilhadas pela interface, pelo armazenamento e pelos exportadores).
export const TRIMS = {
  '6x9': { label: '6 × 9 pol. (padrão KDP brochura)', w: 432, h: 648 },
  '5.5x8.5': { label: '5,5 × 8,5 pol.', w: 396, h: 612 },
  '5x8': { label: '5 × 8 pol. (bolso)', w: 360, h: 576 },
};
export const ORNAMENTS = { asteriscos: '* * *', pontos: '•  •  •', linha: '———' };
export const ORNAMENT_LABELS = { asteriscos: '* * *', pontos: '•  •  •', linha: '———' };
export const DEFAULT_LAYOUT = { trim: '6x9', dropCap: true, indent: true, justify: false, ornament: 'asteriscos' };
export const DEFAULT_EXTRAS = { dedication: '', rights: '', about: '' };

export function sanitizeLayout(l) {
  const x = l && typeof l === 'object' ? l : {};
  const b = (k) => (x[k] === undefined ? DEFAULT_LAYOUT[k] : !!x[k]);
  return { trim: TRIMS[x.trim] ? x.trim : DEFAULT_LAYOUT.trim, dropCap: b('dropCap'), indent: b('indent'), justify: b('justify'), ornament: ORNAMENTS[x.ornament] ? x.ornament : DEFAULT_LAYOUT.ornament };
}
export function sanitizeExtras(e) {
  const x = e && typeof e === 'object' ? e : {};
  const s = (v, n) => String(v ?? '').slice(0, n);
  return { dedication: s(x.dedication, 300), rights: s(x.rights, 800), about: s(x.about, 1200) };
}
