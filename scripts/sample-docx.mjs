// Gera um DOCX de exemplo: node scripts/sample-docx.mjs saida.docx
import fs from 'node:fs';
import { buildDocx } from '../public/js/export/docx.js';
import { mockGenerate } from '../public/js/mock.js';
const out = process.argv[2] || 'sample.docx';
const ch = (n) => mockGenerate({ task: 'chapter', messages: [{ content: `TEMA: Café\nCAPITULO_ALVO: ${n} | x\nTAMANHO ALVO: cerca de 500 palavras` }] }).split('---RESUMO---')[0];
const png = new Uint8Array(fs.readFileSync(new URL('../tests/fixtures/cover.png', import.meta.url)));
fs.writeFileSync(out, buildDocx({ title: 'O guia do Café & da Ação', subtitle: 'Sub', author: 'Fulana', language: 'pt-BR', coverPng: png, dedication: 'Para quem nunca desistiu.', about: 'Fulana escreve sobre café.', layout: { justify: true }, chapters: [1, 2, 3].map((n) => ({ title: `Capítulo de teste ${n}`, text: ch(n) })) }));
console.log(out);
