// Conformidade: páginas legais, rodapé com dados da empresa, aceite na compra, transparência e ausência de rastreadores.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EMPRESA, TERMOS_VERSAO, pendente } from '../public/js/empresa.js';

const pub = (f) => fs.readFileSync(path.join('public', f), 'utf8');
const PAGES = ['index.html', 'estudio.html', 'termos.html', 'privacidade.html', 'legal.html'];
const jsFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? jsFiles(path.join(dir, d.name)) : d.name.endsWith('.js') ? [path.join(dir, d.name)] : []));

test('toda página tem rodapé com razão social, CNPJ, endereço, contato e links legais', () => {
  for (const f of PAGES) {
    const html = pub(f);
    const foot = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
    assert.ok(foot, `${f} sem rodapé`);
    for (const k of ['razaoSocial', 'cnpj', 'endereco']) assert.match(foot, new RegExp(`data-empresa="${k}"`), `${f}: falta ${k}`);
    assert.match(foot, /data-empresa-mail/, `${f}: falta e-mail`);
    for (const href of ['termos.html', 'privacidade.html', 'termos.html#reembolso']) assert.ok(foot.includes(`href="${href}"`), `${f}: falta link ${href}`);
    assert.match(html, /js\/(rodape|app)\.js/, `${f}: nada preenche os dados da empresa`);
  }
});

test('dados da empresa: todos os campos existem; marcadores pendentes são reconhecidos', () => {
  for (const k of ['razaoSocial', 'cnpj', 'endereco', 'email', 'encarregado', 'foro']) assert.equal(typeof EMPRESA[k], 'string', k);
  assert.equal(pendente('[CNPJ]'), true); assert.equal(pendente('12.345.678/0001-90'), false);
  assert.match(TERMOS_VERSAO, /^[\w.-]{1,32}$/);
});

test('termos: preço, prazo, sem renovação automática, cancelamento e reembolso de 7 dias', () => {
  const t = pub('termos.html');
  assert.match(t, /id="reembolso"/);
  assert.match(t, /7 dias/); assert.match(t, /art\. 49/);
  assert.match(t, /sem renovação automática/i);
  assert.match(t, /Cancelamento/);
  assert.match(t, /R\$ 19,90 por 30 dias/);
});

test('privacidade: controlador, encarregado, finalidades, compartilhamento, direitos e cada chave de armazenamento usada no código', () => {
  const p = pub('privacidade.html');
  for (const s of ['data-empresa="encarregado"', 'art. 18', 'ANPD', 'Mercado Pago', 'Cloudflare', 'Groq', 'Google', 'OpenRouter', 'Anthropic', 'id="cookies"', 'não grava cookies']) assert.ok(p.includes(s), `falta: ${s}`);
  const keys = new Set();
  for (const f of jsFiles('public/js')) for (const m of fs.readFileSync(f, 'utf8').matchAll(/'(escriba\.v1\.[\w.]+)'/g)) keys.add(m[1]);
  assert.ok(keys.size >= 8);
  for (const k of keys) assert.ok(p.includes(`<code>${k}</code>`), `chave ${k} não está descrita na política`);
});

test('nenhum rastreador (Analytics, pixel etc.) carregado sem consentimento', () => {
  const files = [...PAGES.map((f) => path.join('public', f)), ...jsFiles('public/js')];
  // procura os endereços e chamadas dos scripts (o texto da política pode citar os nomes das ferramentas)
  const trackers = /googletagmanager\.com|google-analytics\.com|gtag\(|fbq\(|connect\.facebook\.net|posthog\.com|hotjar\.com|clarity\.ms|plausible\.io|mxpnl\.com|cdn\.segment\.com|analytics\.tiktok\.com|cloudflareinsights\.com/i;
  for (const f of files) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), trackers, f);
  assert.doesNotMatch(pub('_headers'), /googletagmanager|facebook/);
});

test('compra do Passe Pro exige checkbox de aceite e mostra prazo, não renovação e reembolso', () => {
  const app = fs.readFileSync('public/js/app.js', 'utf8');
  assert.match(app, /id="p-terms"/);
  assert.match(app, /id="p-buy" disabled/);
  assert.match(app, /não renova sozinho/);
  assert.match(app, /startCheckout\(\{ termsVersion: TERMOS_VERSAO \}\)/);
  assert.match(app, /refundLine\(\)/);
  assert.doesNotMatch(app, /Ao comprar você concorda/);
});

test('landing: preço com prazo e renovação, FAQ com cancelamento, reembolso e coleta de dados', () => {
  const i = pub('index.html');
  assert.match(i, /id="duvidas"/);
  for (const s of ['sem renovação automática', 'Como cancelar?', 'Como peço reembolso?', 'Quais dados vocês coletam?', 'cookies, Google Analytics ou pixel']) assert.ok(i.includes(s), `falta: ${s}`);
});
