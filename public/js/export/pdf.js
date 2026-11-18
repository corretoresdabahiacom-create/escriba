// Gerador de PDF com jsPDF (formatos 6x9", 5,5x8,5" e 5x8"): capa, folha de rosto, direitos, dedicatória, sumário com
// páginas, capítulos com abertura (número, título, ornamento e capitular opcional), cabeçalhos corridos, numeração
// a partir do capítulo 1, controle de viúvas/órfãs, recuo de parágrafo, justificação opcional e marcadores (bookmarks).
// `jsPDF` é injetado (navegador: window.jspdf.jsPDF; Node/testes: import 'jspdf').

import { parseBlocks } from '../md.js';
import { labelsFor, pngSize, rightsLines } from './common.js';
import { TRIMS, ORNAMENTS, sanitizeLayout } from '../layout.js';

// Fontes padrão do PDF só cobrem WinAnsi: normaliza o que não existe nela.
const MAP = { '‘': '‘', '’': '’', '“': '“', '”': '”', '…': '…', '–': '–', '—': '—', '•': '•', '€': '€', '™': '™' };
export function pdfSafe(s) {
  return String(s ?? '')
    .replace(/[   ]/g, ' ')
    .replace(/[→⇒]/g, '->').replace(/[←]/g, '<-')
    .replace(/[✓✔]/g, 'v').replace(/[✗✘]/g, 'x')
    .replace(/[​-‏️]/g, '')
    .replace(/[^ -~¡-ÿ\n]/g, (c) => MAP[c] || '');
}

export function buildPdf(book, { jsPDF }) {
  const lang = book.language || 'pt-BR';
  const L = labelsFor(lang);
  const layout = sanitizeLayout(book.layout);
  const trim = TRIMS[layout.trim];
  const PAGE = { w: trim.w, h: trim.h };
  const side = Math.round(PAGE.w * 0.125);
  const M = { top: Math.round(PAGE.h * 0.098), bottom: Math.round(PAGE.h * 0.104), left: side, right: side };
  const BODY = layout.trim === '5x8' ? 10.5 : 11;
  const LEAD = BODY * 1.42;
  const INDENT = BODY * 1.4;
  const orn = pdfSafe(ORNAMENTS[layout.ornament] || ORNAMENTS.asteriscos).replace(/—/g, '-');

  const chapters = (book.chapters || []).filter((c) => c && (c.text || '').trim());
  const about = String(book.about || '').trim();
  const sections = chapters.map((c, i) => ({ title: c.title, text: c.text, label: `${L.chapter} ${i + 1}`, toc: `${i + 1}.  ${c.title}` }));
  if (about) sections.push({ title: L.about, text: about.split(/\n+/).join('\n\n'), label: '', toc: L.about });

  const doc = new jsPDF({ unit: 'pt', format: [PAGE.w, PAGE.h], compress: true });
  doc.setProperties({ title: pdfSafe(book.title), author: pdfSafe(book.author), subject: pdfSafe(book.subtitle || ''), keywords: pdfSafe((book.keywords || []).join(', ')), creator: 'Escriba' });

  const textW = PAGE.w - M.left - M.right;
  const bottom = PAGE.h - M.bottom;
  let y = M.top;

  const setBody = (style = 'normal', size = BODY) => { doc.setFont('times', style); doc.setFontSize(size); doc.setTextColor(25, 25, 25); };
  const setHead = (size, style = 'bold') => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(15, 15, 15); };
  const fontStyle = (r) => (r.b && r.i ? 'bolditalic' : r.b ? 'bold' : r.i ? 'italic' : 'normal');
  const newPage = () => { doc.addPage([PAGE.w, PAGE.h]); y = M.top; };
  const ensure = (h) => { if (y + h > bottom) newPage(); };

  // ── Capa
  const cs = pngSize(book.coverPng);
  if (book.coverPng?.length && cs) {
    const ratio = cs.w / cs.h;
    const w = Math.min(PAGE.w, PAGE.h * ratio), h = w / ratio;
    doc.addImage(book.coverPng, 'PNG', (PAGE.w - w) / 2, (PAGE.h - h) / 2, w, h);
    doc.addPage([PAGE.w, PAGE.h]);
  }

  // ── Folha de rosto
  setHead(26);
  const tl = doc.splitTextToSize(pdfSafe(book.title || 'Sem título'), textW);
  let ty = PAGE.h * 0.29;
  doc.text(tl, PAGE.w / 2, ty, { align: 'center', lineHeightFactor: 1.2 });
  ty += tl.length * 31 + 6;
  if (book.subtitle) {
    setBody('italic', 14);
    const sl = doc.splitTextToSize(pdfSafe(book.subtitle), textW);
    doc.text(sl, PAGE.w / 2, ty, { align: 'center' });
    ty += sl.length * 18 + 22;
  }
  doc.setDrawColor(150, 150, 150); doc.setLineWidth(0.6);
  doc.line(PAGE.w / 2 - 22, ty, PAGE.w / 2 + 22, ty);
  setBody('normal', 13);
  doc.text(pdfSafe(book.author || ''), PAGE.w / 2, Math.max(ty + 34, PAGE.h * 0.5), { align: 'center', charSpace: 0.8 });

  // ── Direitos autorais (verso da folha de rosto)
  doc.addPage([PAGE.w, PAGE.h]);
  setBody('normal', 8.5);
  doc.setTextColor(90, 90, 90);
  let ry = PAGE.h - M.bottom - 20;
  const rl = rightsLines(book, L).flatMap((r) => doc.splitTextToSize(pdfSafe(r), textW * 0.8));
  ry -= (rl.length - 1) * 12;
  rl.forEach((r) => { doc.text(r, PAGE.w / 2, ry, { align: 'center' }); ry += 12; });

  // ── Dedicatória
  const dedication = String(book.dedication || '').trim();
  if (dedication) {
    doc.addPage([PAGE.w, PAGE.h]);
    setBody('italic', 12.5);
    const dl = doc.splitTextToSize(pdfSafe(dedication), textW * 0.7);
    doc.text(dl, PAGE.w / 2, PAGE.h * 0.36, { align: 'center', lineHeightFactor: 1.5 });
  }

  // ── Sumário (páginas reservadas; preenchido depois, quando os números de página forem conhecidos)
  const perTocPage = 24;
  const tocPages = Math.max(1, Math.ceil(sections.length / perTocPage));
  const tocStart = doc.getNumberOfPages() + 1;
  for (let i = 0; i < tocPages; i++) doc.addPage([PAGE.w, PAGE.h]);

  // ── Layout de texto
  /** Quebra runs em linhas; `widthFor(n)` dá a largura da linha n (permite recuo e capitular). */
  function layoutRuns(runs, widthFor, size, baseStyle = 'normal') {
    const toks = [];
    for (const r of runs) {
      const st = baseStyle === 'italic' ? (r.b ? 'bolditalic' : 'italic') : fontStyle(r);
      const parts = pdfSafe(r.t).split(/(\s+)/);
      for (const p of parts) if (p) toks.push({ t: p, st, space: /^\s+$/.test(p) });
    }
    const lines = [];
    let cur = [], w = 0;
    for (const tk of toks) {
      doc.setFont('times', tk.st); doc.setFontSize(size);
      const tw = doc.getTextWidth(tk.space ? ' ' : tk.t);
      if (tk.space) { if (cur.length) { cur.push({ ...tk, t: ' ', w: tw }); w += tw; } continue; }
      if (w + tw > widthFor(lines.length) && cur.length) {
        while (cur.length && cur[cur.length - 1].space) cur.pop();
        lines.push(cur); cur = []; w = 0;
      }
      cur.push({ ...tk, w: tw }); w += tw;
    }
    while (cur.length && cur[cur.length - 1].space) cur.pop();
    if (cur.length) lines.push(cur);
    return lines;
  }

  /** Desenha linhas com controle de viúvas/órfãs. offsetFor(n) = deslocamento x da linha n; justify opcional. */
  function drawLines(lines, x, size, lead, { offsetFor = () => 0, widthFor = () => textW, justify = false } = {}) {
    let i = 0;
    while (i < lines.length) {
      const fit = Math.floor((bottom - y) / lead);
      const left = lines.length - i;
      if (fit < 1 || (left >= 2 && fit < 2 && i === 0)) { newPage(); continue; }
      let take = Math.min(left, fit);
      if (take < left && left - take === 1 && take > 2) take -= 1; // evita deixar 1 linha sozinha na página seguinte
      for (let k = 0; k < take; k++, i++) {
        const ln = lines[i];
        const last = i === lines.length - 1;
        let extra = 0;
        const spaces = ln.filter((t) => t.space).length;
        if (justify && !last && spaces) {
          const natural = ln.reduce((a, t) => a + t.w, 0);
          const gap = (widthFor(i) - natural) / spaces;
          const sw = ln.find((t) => t.space).w;
          if (gap > 0 && gap <= sw * 1.6) extra = gap;
        }
        let cx = x + offsetFor(i);
        for (const tk of ln) {
          doc.setFont('times', tk.st); doc.setFontSize(size); doc.setTextColor(25, 25, 25);
          if (!tk.space) doc.text(tk.t, cx, y);
          cx += tk.w + (tk.space ? extra : 0);
        }
        y += lead;
      }
    }
  }

  let afterBreak = true; // primeiro parágrafo depois de título/lista/citação/ornamento não leva recuo
  let capDone = false;

  function drawParagraph(runs, { dropCap = false } = {}) {
    setBody();
    const indent = layout.indent && !afterBreak ? INDENT : 0;
    const useCap = dropCap && layout.dropCap && /^[A-Za-zÀ-ÿ]/.test(runs[0]?.t || '');
    if (useCap) {
      ensure(LEAD * 3);
      const ch = pdfSafe(runs[0].t).charAt(0);
      const capSize = BODY * 3.1;
      doc.setFont('times', 'bold'); doc.setFontSize(capSize);
      const capW = doc.getTextWidth(ch) + 4;
      const rest = [{ ...runs[0], t: runs[0].t.slice(1) }, ...runs.slice(1)];
      const widthFor = (n) => (n < 2 ? textW - capW : textW);
      const lines = layoutRuns(rest, widthFor, BODY);
      const y0 = y, capPage = doc.getNumberOfPages();
      drawLines(lines, M.left, BODY, LEAD, { offsetFor: (n) => (n < 2 ? capW : 0), widthFor, justify: layout.justify });
      doc.setFont('times', 'bold'); doc.setFontSize(capSize); doc.setTextColor(25, 25, 25);
      doc.setPage(capPage);
      doc.text(ch, M.left, y0 + LEAD * 1.62);
      if (lines.length < 2) y = y0 + LEAD * 2; // garante espaço da capitular
      y += layout.indent ? 0 : 6;
    } else {
      const widthFor = (n) => (n === 0 ? textW - indent : textW);
      const lines = layoutRuns(runs, widthFor, BODY);
      drawLines(lines, M.left, BODY, LEAD, { offsetFor: (n) => (n === 0 ? indent : 0), widthFor, justify: layout.justify });
      y += layout.indent ? 0 : 6;
    }
    afterBreak = false;
  }

  function drawBlock(b) {
    if (b.t === 'h2' || b.t === 'h3') {
      const size = b.t === 'h2' ? 15 : 12.5;
      ensure(size * 1.4 + LEAD * 3);
      y += b.t === 'h2' ? 12 : 8;
      setHead(size);
      const txt = pdfSafe(b.runs.map((r) => r.t).join(''));
      const ls = doc.splitTextToSize(txt, textW);
      doc.text(ls, M.left, y, { lineHeightFactor: 1.2 });
      y += ls.length * size * 1.25 + 8;
      afterBreak = true;
    } else if (b.t === 'p') {
      drawParagraph(b.runs, { dropCap: !capDone });
      capDone = true;
      if (layout.indent) y += 1.5;
    } else if (b.t === 'quote') {
      y += 4;
      const lines = layoutRuns(b.runs, () => textW - 32, BODY, 'italic');
      ensure(LEAD * Math.min(lines.length, 3));
      const x0 = M.left + 10, ytop = y - LEAD + 4;
      drawLines(lines, M.left + 24, BODY, LEAD, { widthFor: () => textW - 32 });
      doc.setDrawColor(170, 170, 170); doc.setLineWidth(1.2);
      doc.line(x0, ytop, x0, y - LEAD + 4);
      y += 8;
      afterBreak = true;
    } else if (b.t === 'ul' || b.t === 'ol') {
      y += 3;
      b.items.forEach((it, i) => {
        const lines = layoutRuns(it, () => textW - 22, BODY);
        ensure(LEAD * Math.min(lines.length, 2));
        setBody();
        doc.text(b.t === 'ul' ? '•' : `${i + 1}.`, M.left + 4, y);
        drawLines(lines, M.left + 22, BODY, LEAD, { widthFor: () => textW - 22 });
        y += 2;
      });
      y += 6;
      afterBreak = true;
    } else if (b.t === 'hr') {
      ensure(34); setBody(); doc.text(orn, PAGE.w / 2, y + 10, { align: 'center' }); y += 32;
      afterBreak = true;
    }
  }

  // ── Capítulos (e "Sobre o autor")
  const starts = [];
  sections.forEach((sec) => {
    newPage();
    starts.push(doc.getNumberOfPages());
    y = M.top + PAGE.h * 0.07;
    if (sec.label) {
      setHead(9, 'normal');
      doc.setTextColor(110, 110, 110);
      doc.text(sec.label.toUpperCase(), M.left, y, { charSpace: 1.6 });
      y += 26;
    }
    setHead(21);
    const lines = doc.splitTextToSize(pdfSafe(sec.title), textW);
    doc.text(lines, M.left, y, { lineHeightFactor: 1.2 });
    y += lines.length * 25 + 4;
    doc.setDrawColor(150, 150, 150); doc.setLineWidth(0.6);
    doc.line(M.left, y, M.left + 40, y);
    y += 30;
    afterBreak = true; capDone = !sec.label; // capitular só nos capítulos

    for (const b of parseBlocks(sec.text)) drawBlock(b);
  });

  // ── Preenche sumário
  const first = starts[0] || doc.getNumberOfPages();
  for (let p = 0; p < tocPages; p++) {
    doc.setPage(tocStart + p);
    let ty2 = M.top + 20;
    if (p === 0) { setHead(20); doc.text(pdfSafe(L.contents), M.left, ty2); ty2 += 38; }
    sections.slice(p * perTocPage, (p + 1) * perTocPage).forEach((sec, k) => {
      const i = p * perTocPage + k;
      setBody('normal', 11.5);
      const label = pdfSafe(sec.toc);
      const fit = doc.splitTextToSize(label, textW - 34)[0];
      doc.text(fit + (fit.length < label.length ? '…' : ''), M.left, ty2);
      doc.text(String(starts[i] - first + 1), PAGE.w - M.right, ty2, { align: 'right' });
      ty2 += 19;
    });
  }

  // ── Cabeçalhos corridos, numeração e marcadores
  const total = doc.getNumberOfPages();
  const startSet = new Set(starts);
  const chapterOf = (p) => { let k = -1; starts.forEach((s, i) => { if (s <= p) k = i; }); return k; };
  for (let p = 1; p <= total; p++) {
    if (p < first) continue;
    doc.setPage(p);
    const label = p - first + 1;
    doc.setTextColor(120, 120, 120);
    if (!startSet.has(p)) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
      const txt = label % 2 === 0 ? book.title : sections[chapterOf(p)]?.title;
      const fit = doc.splitTextToSize(pdfSafe(txt || '').toUpperCase(), textW)[0] || '';
      doc.text(fit, PAGE.w / 2, M.top - 24, { align: 'center', charSpace: 1.2 });
    }
    setBody('normal', 9);
    doc.setTextColor(120, 120, 120);
    doc.text(String(label), PAGE.w / 2, PAGE.h - 34, { align: 'center' });
  }
  if (doc.outline?.add) sections.forEach((sec, i) => doc.outline.add(null, pdfSafe(sec.title), { pageNumber: starts[i] }));

  return new Uint8Array(doc.output('arraybuffer'));
}
