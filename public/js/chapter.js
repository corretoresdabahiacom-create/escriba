// Escrita de um capítulo com extensão automática: se a IA entregar bem menos que o alvo, pede UMA continuação.
// Função pura em relação à rede (recebe `ai`), o que a torna testável sem provedor.
import { chapterPrompt, extendPrompt, SIZES } from './prompts.js';
import { splitChapterAndSummary, cleanChapterText, clampStr } from './parse.js';
import { countWords } from './md.js';

export const EXTEND_BELOW = 0.55; // fração do alvo abaixo da qual pedimos continuação

/**
 * @param {object} project
 * @param {number} index
 * @param {(req:object)=>Promise<string>} ai
 * @returns {Promise<{text:string, resumo:string, extended:boolean, words:number}>}
 */
export async function writeChapter(project, index, ai) {
  const c = project.chapters[index];
  const target = (SIZES[project.brief.tamanho] || SIZES.medio).words;
  const first = splitChapterAndSummary(await ai(chapterPrompt(project, index)));
  let text = cleanChapterText(first.text, c.title);
  let resumo = first.summary;
  if (countWords(text) < 30) throw new Error('O modelo devolveu um texto curto demais. Tente novamente.');

  let extended = false;
  if (countWords(text) < target * EXTEND_BELOW) {
    try {
      const more = splitChapterAndSummary(await ai(extendPrompt(project, index, text)));
      const add = cleanChapterText(more.text, c.title);
      if (countWords(add) >= 40) {
        text = `${text.replace(/\s+$/, '')}\n\n${add}`;
        resumo = more.summary || resumo;
        extended = true;
      }
    } catch { /* mantém a versão curta: o aviso de "capítulo curto" aparece na Revisão */ }
  }
  return { text, resumo: resumo || clampStr(text.slice(0, 280), 280), extended, words: countWords(text) };
}
