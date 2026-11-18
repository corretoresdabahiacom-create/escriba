// Verificações automáticas de qualidade do texto (sem IA, instantâneas e determinísticas).
// Devolve achados por capítulo; a revisão com IA (prompts.reviewPrompt) complementa com julgamento editorial.
import { countWords } from './md.js';
import { SIZES } from './prompts.js';

const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const snip = (s, n = 90) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

const LEAK = [
  [/\[\s*(\.\.\.|…|inserir|insert|todo|tbd)[^\]]*\]/i, 'Marcador de lugar no texto'],
  [/\blorem ipsum\b/i, 'Texto de exemplo (lorem ipsum)'],
  [/---\s*RESUMO\s*---/i, 'O marcador de resumo ficou no texto'],
  [/\b(como (um )?(modelo de )?(ia|intelig[eê]ncia artificial)|as an ai|como modelo de linguagem)\b/i, 'O texto fala de si como IA'],
  [/^\s*#{1,6}\s*cap[ií]tulo\s+\d+/im, 'Título "Capítulo N" repetido dentro do texto'],
  [/^\s*(claro|certo|aqui est[aá]|segue|sure|here is)\b.{0,80}[:!]\s*$/im, 'Preâmbulo do modelo ("Claro! Aqui está…")'],
  [/```/, 'Cerca de código (```) no texto'],
];
const PROMISE = /\b(resultado[s]? garantido[s]?|garantia de (lucro|resultado|cura)|100% (garantid|seguro|eficaz)|sem (nenhum )?risco|enriquec(a|er) rapidamente|cura (definitiva|garantida)|guaranteed results?|risk[- ]free)\b/i;
const FACT = [
  /\b\d{1,3}(?:[.,]\d+)?\s?%/,
  /\b(segundo|de acordo com|conforme)\s+(um|uma|o|a|os|as)?\s*(estudo|pesquisa|levantamento|relat[óo]rio|artigo|especialista|cientistas?)s?\b/i,
  /\b(estudos|pesquisas|cientistas)\s+(mostram|apontam|comprovam|indicam|revelam)\b/i,
  /\b(according to|studies show|research shows)\b/i,
  /\bem\s+(19|20)\d{2},?\s+(a|o|um|uma)\s+[A-ZÁÉÍÓÚ]/,
];
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

/**
 * @param {{brief:{tamanho:string}, chapters:{title:string,text:string}[]}} project
 * @returns {{chapter:number,level:'warn'|'info',code:string,message:string,snippet?:string}[]} chapter é 1-based (0 = livro todo)
 */
export function lintBook(project) {
  const out = [];
  const target = (SIZES[project.brief?.tamanho] || SIZES.medio).words;
  const chapters = project.chapters || [];
  const add = (chapter, level, code, message, snippet) => out.push({ chapter, level, code, message, ...(snippet ? { snippet } : {}) });

  const written = chapters.map((c, i) => ({ c, i, n: countWords(c.text) })).filter((x) => x.n > 0);
  const sorted = written.map((x) => x.n).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;

  chapters.forEach((c, i) => {
    const n = countWords(c.text);
    const ch = i + 1;
    if (!n) { add(ch, 'warn', 'vazio', 'Capítulo ainda sem texto.'); return; }
    const text = c.text;

    if (n < target * 0.5) add(ch, 'warn', 'curto', `Só ${n} palavras (o alvo é ~${target}). Peça para a IA aprofundar ou reescreva com “Aprofunde com mais detalhes”.`);
    else if (written.length >= 3 && median && n < median * 0.45) add(ch, 'info', 'desigual', `Muito menor que os demais (${n} palavras; a mediana é ${median}).`);
    else if (written.length >= 3 && median && n > median * 2.4) add(ch, 'info', 'desigual', `Muito maior que os demais (${n} palavras; a mediana é ${median}). Considere dividir em dois capítulos.`);

    if (!/[.!?…"”')\]*:]\s*$/.test(text.trim())) add(ch, 'warn', 'cortado', 'O texto parece terminar no meio de uma frase (resposta da IA cortada?).', snip(text.trim().slice(-80)));
    if (n > 600 && !/^\s*#{2,}\s/m.test(text)) add(ch, 'info', 'sem-subtitulos', 'Capítulo longo sem subtítulos; subtítulos ajudam a leitura.');
    if (EMOJI.test(text)) add(ch, 'info', 'emoji', 'Há emojis no texto.');
    if (/^\s*neste cap[ií]tulo\b/i.test(text)) add(ch, 'info', 'abertura-fraca', 'Abre com “Neste capítulo…”; uma cena, pergunta ou problema concreto prende mais.');

    for (const [re, msg] of LEAK) { const m = re.exec(text); if (m) add(ch, 'warn', 'vazamento', msg, snip(m[0])); }
    const pm = PROMISE.exec(text); if (pm) add(ch, 'warn', 'promessa', 'Promessa de resultado garantido: evite (risco legal e de reputação).', snip(pm[0]));

    const facts = [];
    for (const re of FACT) { const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'); let m; while ((m = g.exec(text)) && facts.length < 3) facts.push(snip(text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30))); }
    if (facts.length) add(ch, 'info', 'checar-fato', 'Afirmação com número ou fonte: confirme se é verdadeira ou troque por um exemplo hipotético (a IA pode inventar dados).', facts[0]);
  });

  // aberturas repetidas entre capítulos
  const opens = new Map();
  written.forEach(({ c, i }) => {
    const key = norm(c.text.replace(/^#+\s.*$/gm, '')).split(' ').slice(0, 5).join(' ');
    if (key.split(' ').length < 5) return;
    if (opens.has(key)) add(i + 1, 'warn', 'abertura-repetida', `Começa igual ao capítulo ${opens.get(key) + 1}.`, snip(c.text));
    else opens.set(key, i);
  });

  // frases longas repetidas entre capítulos
  const seen = new Map();
  written.forEach(({ c, i }) => {
    const sentences = c.text.replace(/^#+\s.*$/gm, '').split(/(?<=[.!?…])\s+/);
    for (const sent of sentences) {
      const k = norm(sent);
      if (k.split(' ').length < 8) continue;
      if (seen.has(k) && seen.get(k) !== i) {
        if (!out.some((o) => o.chapter === i + 1 && o.code === 'repetido')) add(i + 1, 'warn', 'repetido', `Repete uma frase do capítulo ${seen.get(k) + 1}.`, snip(sent));
      } else if (!seen.has(k)) seen.set(k, i);
    }
  });

  const order = { warn: 0, info: 1 };
  return out.sort((a, b) => a.chapter - b.chapter || order[a.level] - order[b.level]);
}

export const summarizeLint = (issues) => ({ warn: issues.filter((x) => x.level === 'warn').length, info: issues.filter((x) => x.level === 'info').length });
