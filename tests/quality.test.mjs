import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { jsPDF } from 'jspdf';
import { lintBook, summarizeLint } from '../public/js/lint.js';
import { writeChapter } from '../public/js/chapter.js';
import { chapterPrompt, extendPrompt, reviewPrompt, SIZES } from '../public/js/prompts.js';
import { mockGenerate } from '../public/js/mock.js';
import { sanitizeProject, newProject } from '../public/js/store.js';
import { sanitizeLayout, TRIMS } from '../public/js/layout.js';
import { buildPdf } from '../public/js/export/pdf.js';
import { buildDocx } from '../public/js/export/docx.js';
import { buildEpub } from '../public/js/export/epub.js';

const words = (n, seed = 'palavra') => Array.from({ length: n }, (_, i) => `${seed}${i % 37}`).join(' ') + '.';
const proj = (chs, tamanho = 'curto') => ({ brief: { tamanho, tema: 't', idioma: 'pt-BR', tom: 'x', publico: 'y', autor: 'a' }, title: 'T', subtitle: '', chapters: chs });

test('lint: capítulo vazio, curto, cortado e vazamentos', () => {
  const target = SIZES.curto.words;
  const issues = lintBook(proj([
    { title: 'A', text: '' },
    { title: 'B', text: 'Texto curto sem fim' },
    { title: 'C', text: `${words(target)} Claro! Aqui está o capítulo:\n[inserir exemplo]\nComo modelo de IA eu não posso.` },
  ]));
  const codes = (n) => issues.filter((x) => x.chapter === n).map((x) => x.code);
  assert.ok(codes(1).includes('vazio'));
  assert.ok(codes(2).includes('curto') && codes(2).includes('cortado'));
  assert.ok(codes(3).includes('vazamento'));
  assert.ok(summarizeLint(issues).warn >= 4);
});

test('lint: promessas, afirmações a checar, aberturas e frases repetidas', () => {
  const t = SIZES.curto.words;
  const rep = 'Esta frase bem longa se repete exatamente em dois capítulos diferentes do mesmo livro.';
  const issues = lintBook(proj([
    { title: 'A', text: `Neste capítulo vamos ver como funciona. ${words(t)} Resultado garantido em 30 dias, segundo um estudo, 87% melhoram. ${rep}` },
    { title: 'B', text: `Neste capítulo vamos ver como funciona. ${words(t, 'outra')} ${rep}` },
  ]));
  const has = (n, c) => issues.some((x) => x.chapter === n && x.code === c);
  assert.ok(has(1, 'promessa')); assert.ok(has(1, 'checar-fato')); assert.ok(has(1, 'abertura-fraca'));
  assert.ok(has(2, 'abertura-repetida')); assert.ok(has(2, 'repetido'));
});

test('lint: texto limpo não gera alertas', () => {
  const t = SIZES.curto.words;
  const clean = (s) => `## Um subtítulo\n\n${words(t, s)}`;
  const issues = lintBook(proj([{ title: 'A', text: `Uma cena diferente abre este capítulo. ${clean('a')}` }, { title: 'B', text: `Outra pergunta curiosa começa aqui? ${clean('b')}` }]));
  assert.equal(summarizeLint(issues).warn, 0, JSON.stringify(issues));
});

test('chapter: pede UMA extensão quando o texto sai curto e junta os dois trechos', async () => {
  const p = proj([{ title: 'A', summary: 'x', text: '' }], 'medio');
  const calls = [];
  const ai = async (req) => {
    calls.push(req.task);
    return req.task === 'extend' ? `## Mais\n\n${words(300, 'novo')}\n---RESUMO---\nResumo final.` : `${words(120)}\n---RESUMO---\nResumo inicial.`;
  };
  const r = await writeChapter(p, 0, ai);
  assert.deepEqual(calls, ['chapter', 'extend']);
  assert.ok(r.extended && r.words > 400 && r.resumo === 'Resumo final.');
});

test('chapter: sem extensão quando já atinge o alvo; erro na extensão mantém a versão curta', async () => {
  const p = proj([{ title: 'A', summary: '', text: '' }], 'curto');
  let n = 0;
  const ok = await writeChapter(p, 0, async () => { n++; return `${words(SIZES.curto.words)}\n---RESUMO---\nR.`; });
  assert.equal(n, 1); assert.equal(ok.extended, false);
  const p2 = proj([{ title: 'A', summary: '', text: '' }], 'longo');
  const short = await writeChapter(p2, 0, async (req) => { if (req.task === 'extend') throw new Error('cota'); return `${words(100)}\n---RESUMO---\nR.`; });
  assert.equal(short.extended, false); assert.ok(short.words < 200);
  await assert.rejects(writeChapter(p2, 0, async () => 'curto'), /curto demais/);
});

test('prompts: alvo de tamanho, aberturas anteriores e ponte para o próximo capítulo', () => {
  const p = proj([{ title: 'Um', summary: 'a', resumo: 'r1', text: 'Era uma vez um leitor curioso que abriu o livro.' }, { title: 'Dois', summary: 'b', text: '' }, { title: 'Três', summary: 'c', text: '' }]);
  const req = chapterPrompt(p, 1);
  const c = req.messages[0].content;
  assert.match(c, /TAMANHO ALVO: cerca de \d+ palavras/); assert.match(c, /Aberturas já usadas/); assert.match(c, /Era uma vez/); assert.match(c, /"Três"/);
  assert.match(req.system, /NÃO invente estatísticas/);
  assert.equal(extendPrompt(p, 1, 'abc def').task, 'extend');
  assert.equal(reviewPrompt(p).task, 'review');
});

test('mock: capítulo respeita o tamanho alvo e a revisão devolve JSON válido', () => {
  const t = mockGenerate({ task: 'chapter', messages: [{ content: 'TEMA: x\nCAPITULO_ALVO: 1 | A\nTAMANHO ALVO: cerca de 800 palavras' }] }).split('---RESUMO---')[0];
  const n = t.split(/\s+/).length;
  assert.ok(n > 600 && n < 1000, String(n));
  assert.ok(Array.isArray(JSON.parse(mockGenerate({ task: 'review', messages: [{ content: 'x' }] })).issues));
});

test('store: sanitiza revisão, extras e layout (valores inválidos viram padrão)', () => {
  const p = sanitizeProject({ ...newProject(), review: { overall: 'ok', issues: [{ chapter: 99, type: 'x', note: 'n', fix: 'f' }, { note: '' }], strengths: ['a'] }, layout: { trim: '9x9', ornament: 'zzz', justify: true }, extras: { about: 'x'.repeat(5000) } });
  assert.equal(p.review.issues.length, 1); assert.equal(p.review.issues[0].chapter, 30);
  assert.equal(p.layout.trim, '6x9'); assert.equal(p.layout.ornament, 'asteriscos'); assert.equal(p.layout.justify, true);
  assert.equal(p.extras.about.length, 1200);
  assert.equal(sanitizeProject({ ...newProject(), step: 'review' }).step, 'review');
});

const mb = (pdf) => { const m = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(Buffer.from(pdf).toString('latin1')); return m && [Math.round(m[1]), Math.round(m[2])]; };
const ch = (n) => mockGenerate({ task: 'chapter', messages: [{ content: `TEMA: x\nCAPITULO_ALVO: ${n} | A\nTAMANHO ALVO: cerca de 400 palavras` }] }).split('---RESUMO---')[0];
const book = (extra = {}) => ({ title: 'Café & Ação', author: 'Fulana', language: 'pt-BR', chapters: [{ title: 'Um', text: ch(1) }, { title: 'Dois', text: ch(2) }], ...extra });

test('pdf: respeita o tamanho de página escolhido e inclui páginas extras', () => {
  for (const [k, t] of Object.entries(TRIMS)) assert.deepEqual(mb(buildPdf(book({ layout: { trim: k } }), { jsPDF })), [t.w, t.h], k);
  const base = buildPdf(book(), { jsPDF });
  const full = buildPdf(book({ dedication: 'Para você', about: 'Sobre mim', rights: '© 2026 Eu', layout: { justify: true, dropCap: false, indent: false } }), { jsPDF });
  assert.ok(full.length > base.length * 0.9);
  const pages = (u8) => (Buffer.from(u8).toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
  assert.equal(pages(full) - pages(base), 2); // dedicatória + "Sobre o autor"
});

test('docx: tamanho de página, rodapé numerado e seções', () => {
  const zip = (u8) => { const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let e = u8.length - 22; while (dv.getUint32(e, true) !== 0x06054b50) e--; const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const o = {}; for (let i = 0; i < n; i++) { const m = dv.getUint16(p + 10, true), cs = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true); const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); const st = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true); const raw = u8.subarray(st, st + cs); o[name] = new TextDecoder().decode(m === 8 ? inflateRawSync(raw) : raw); p += 46 + nl + el + cl; } return o; };
  const f = zip(buildDocx(book({ layout: { trim: '5x8' }, dedication: 'Para você', about: 'Sobre' })));
  assert.match(f['word/document.xml'], /w:pgSz w:w="7200" w:h="11520"/);
  assert.match(f['word/document.xml'], /w:pgNumType w:start="1"/);
  assert.match(f['word/document.xml'], /w:bookmarkStart[^>]+cap1/); assert.match(f['word/document.xml'], /w:hyperlink w:anchor="sobre"/);
  assert.match(f['word/footer1.xml'], /PAGE/); assert.match(f['[Content_Types].xml'], /footer1\.xml/);
});

test('epub: página de direitos, dedicatória, sobre o autor e metadados', () => {
  const zip = (u8) => { const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let e = u8.length - 22; while (dv.getUint32(e, true) !== 0x06054b50) e--; const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const o = {}; for (let i = 0; i < n; i++) { const m = dv.getUint16(p + 10, true), cs = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true); const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); const st = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true); const raw = u8.subarray(st, st + cs); o[name] = new TextDecoder().decode(m === 8 ? inflateRawSync(raw) : raw); p += 46 + nl + el + cl; } return o; };
  const f = zip(buildEpub(book({ dedication: 'Para <você>', about: 'Sobre mim', rights: '© 2026 Eu & Cia', description: '<p>Uma <b>descrição</b></p>', keywords: ['café', 'guia'], layout: { ornament: 'pontos', dropCap: true } })));
  const opf = f['OEBPS/content.opf'];
  for (const id of ['copyright', 'dedication', 'about']) assert.match(opf, new RegExp(`idref="${id}"`));
  assert.ok(opf.indexOf('idref="dedication"') < opf.indexOf('idref="nav"') && opf.indexOf('idref="nav"') < opf.indexOf('idref="ch1"'));
  assert.match(opf, /<dc:description>Uma descrição<\/dc:description>/); assert.match(opf, /<dc:subject>café<\/dc:subject>/);
  assert.match(f['OEBPS/dedication.xhtml'], /Para &lt;você&gt;/); assert.match(f['OEBPS/copyright.xhtml'], /Eu &amp; Cia/);
  assert.match(f['OEBPS/style.css'], /first-letter/); assert.match(f['OEBPS/style.css'], /hr:after\{content:"\\2022/);
  assert.match(f['OEBPS/nav.xhtml'], /about\.xhtml/);
  assert.equal(sanitizeLayout({ ornament: 'x' }).ornament, 'asteriscos');
});
