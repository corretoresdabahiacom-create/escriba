// Gera um PDF de exemplo para inspeção visual: node scripts/sample-pdf.mjs saida.pdf [justify=0|1] [trim]
import fs from 'node:fs';
import { jsPDF } from 'jspdf';
import { buildPdf } from '../public/js/export/pdf.js';
import { mockGenerate } from '../public/js/mock.js';

const [out = 'sample.pdf', justify = '0', trim = '6x9'] = process.argv.slice(2);
const ch = (n, t) => mockGenerate({ task: 'chapter', messages: [{ content: `TEMA: Café\nCAPITULO_ALVO: ${n} | ${t}\nTAMANHO ALVO: cerca de 800 palavras` }] }).split('---RESUMO---')[0];
const png = new Uint8Array(fs.readFileSync(new URL('../tests/fixtures/cover.png', import.meta.url)));
const bytes = buildPdf({
  title: 'O guia do Café e da Ação', subtitle: 'Do zero ao primeiro resultado', author: 'Fulana de Tal', language: 'pt-BR', coverPng: png,
  dedication: 'Para quem nunca desistiu.', about: 'Fulana de Tal escreve sobre café há dez anos.\nVive em Salvador.',
  layout: { justify: justify === '1', trim }, keywords: ['café', 'guia'],
  chapters: [1, 2, 3].map((n) => ({ title: n === 2 ? 'Um título de capítulo bem longo para testar a quebra de linhas na abertura' : `Capítulo de teste ${n}`, text: ch(n, 'x') })),
}, { jsPDF });
fs.writeFileSync(out, bytes);
console.log(out, bytes.length);
