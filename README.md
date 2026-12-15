# Escriba — estúdio de ebooks com IA

Do tema ao arquivo publicável: **briefing → estrutura editável → capítulos → capa → kit KDP/venda → exportação real (EPUB, PDF, DOCX, HTML, Markdown)**.
Grátis, **sem cadastro e sem cartão**. Os livros ficam no navegador do autor (com backup em JSON).

> Evolução do protótipo original (`docs/original/escriba.html`): a landing foi preservada visualmente, as promessas falsas foram corrigidas e tudo o que ela anunciava agora existe de verdade. Veja [`docs/CODIGO-ORIGINAL.md`](docs/CODIGO-ORIGINAL.md).

## O que funciona

| Etapa | Recursos |
|---|---|
| Briefing | tema, público, tom, idioma (pt-BR/en/es), nº e tamanho dos capítulos, observações, autor |
| Estrutura | IA propõe título + capítulos; você edita, reordena, adiciona, remove e aprova |
| Capítulos | gerar um a um ou todos os pendentes (com "parar"); editor Markdown + pré-visualização; reescrever com instrução; desfazer; resumo automático p/ coerência |
| Revisão | verificações locais instantâneas (capítulo cortado/curto, repetição, emojis, promessas, "checar fato") + revisão editorial por IA com correção por apontamento |
| Capa | 4 modelos, 6 motivos, cores editáveis, sugestão por IA; PNG 1600×2560 (proporção KDP) |
| Publicação | 5 títulos, 7 palavras-chave, categorias e descrição (limites da KDP com contadores), kit de venda (headline, benefícios, FAQ, posts) |
| Exportar | **EPUB 3** (formato aceito pela KDP), **PDF** e **DOCX** nos formatos 6×9", 5,5×8,5" e 5×8" (capitular, ornamentos, recuo/justificação opcionais, folha de rosto, direitos, dedicatória, sumário paginado, numeração a partir do cap. 1), HTML, Markdown, backup JSON, checklist de prontidão |
| Sincronização (opcional) | entre aparelhos **sem conta**: código de 125 bits → chave AES-GCM gerada no navegador; o servidor só guarda dados cifrados (Workers KV). Mescla por livro (mais recente vence) com exclusões propagadas |
| Passe Pro (opcional) | pagamento único de 30 dias via Mercado Pago (Pix, cartão, boleto); gera licença `ESC-XXXX-…` guardada no navegador; libera limite por IP, respostas mais longas e fila de provedores própria |
| Segurança | saída da IA sempre escapada (sem `innerHTML` com conteúdo da IA), CSP, validação/limites no servidor, chaves só em secrets ou na sessão |

## Arquitetura

```
public/                 front-end estático (sem build)
  index.html            landing
  estudio.html          app
  js/app.js             interface
  js/api.js             cliente: modo servidor ou modo direto (chave do usuário)
  js/providers.js       Groq · Gemini · OpenRouter · Anthropic · Workers AI (compartilhado c/ o Worker)
  js/prompts.js         prompts (contexto compacto: briefing + estrutura + resumos)
  js/export/*.js        EPUB, DOCX, PDF, HTML/MD (zip.js escreve o ZIP sem dependências)
  js/cover.js           capas em <canvas>
  js/md.js, parse.js    Markdown → AST; parsers tolerantes a saídas de LLM
src/worker.js           API (Cloudflare Worker): /api/health, /api/generate
tests/                  unitários (node:test) + E2E (Playwright + wrangler dev)
```

**Backend gratuito e sem cartão:** Cloudflare Workers (100 mil req/dia) serve o site e a API no mesmo domínio. A IA vem de provedores com plano gratuito sem cartão (**Groq**, **Gemini**, **OpenRouter**) ou do **Workers AI** (sem chave; 10 mil neurons/dia). O Worker tenta os provedores em ordem e troca automaticamente quando a cota de um acaba. O usuário também pode colar a própria chave.

> Os modelos padrão são sugestões e **mudam com frequência** nos planos gratuitos. Todos podem ser trocados por variável de ambiente (`GROQ_MODEL`, …) ou no campo "modelo" das configurações.

## Rodando localmente

```bash
npm install
cp .dev.vars.example .dev.vars   # coloque ao menos uma chave (ex.: GROQ_API_KEY)
npm run dev                      # http://localhost:8787
```

Sem chaves, abra o estúdio e use **Configurações de IA** para colar a sua (modo direto).

## Testes

```bash
npm test                 # unitários: parsers, ZIP, EPUB, DOCX, PDF, qualidade/lint, sincronização (criptografia, mescla, 2 aparelhos), cobrança (MP simulado), Worker
npx playwright install chromium
npm run test:e2e         # sobe o Worker com provedor mock e conduz o estúdio num navegador real
```

O E2E cobre o fluxo completo, valida os arquivos baixados (`unzip -t`, `pdfinfo`, `pdftotext`), persistência, backup/importação, XSS, layout mobile e o modo direto sem servidor.
(Localmente sem acesso ao download do Playwright, use `PW_CHROMIUM=/caminho/do/chrome npm run test:e2e`.)

## Segurança e privacidade

Auditoria, correções e status por requisito em [`docs/SEGURANCA.md`](docs/SEGURANCA.md); plano de incidentes em [`docs/INCIDENTES.md`](docs/INCIDENTES.md); mapa de dados LGPD em [`docs/LGPD-MAPA-DADOS.md`](docs/LGPD-MAPA-DADOS.md). O CI roda `npm audit` (falha em severidade alta/crítica) e os testes de segurança (`tests/security.test.mjs`). Fontes e PDF (jsPDF) são servidos localmente, sem CDN.

## Deploy

Veja [`docs/DEPLOY.md`](docs/DEPLOY.md). Resumo: a cada push na `main`, o workflow roda os testes e publica no **Cloudflare Workers** (com os 2 secrets) e no **GitHub Pages** (sem secrets).

## Limitações conhecidas

- As cotas gratuitas de IA são pequenas e variam por provedor; um livro de 8 capítulos usa ~10 requisições.
- O limitador de taxa do Worker é por instância (best-effort). Para uso público intenso, defina `ACCESS_CODE` ou use um rate limit da Cloudflare.
- A diagramação é bem cuidada, mas não substitui um diagramador: a justificação do PDF não hifeniza (por isso vem desligada por padrão) e o DOCX não tem letra capitular. Para acabamento editorial leve o DOCX a Atticus, Vellum, Reedsy Studio…
- Qualidade do texto depende do modelo gratuito usado; a revisão automática aponta problemas, não garante fatos. Revise números, nomes e fontes.
- Kit KDP/venda: sugestões a partir do tema, **sem dados reais de vendas**. Valide no painel da Amazon. Revise o texto gerado e declare o uso de IA ao publicar na KDP.
- **Cobrança não foi testada com o Mercado Pago real**: os testes usam um MP simulado (assinatura do webhook, idempotência, reembolso, limites). Faça uma compra de teste no sandbox antes de divulgar. O preço padrão (R$ 19,90 por 30 dias) é uma suposição: ajuste `PRO_PRICE_BRL`/`PRO_DAYS`. `public/termos.html` e `public/privacidade.html` são rascunhos e precisam de revisão jurídica; os dados da empresa ficam em `public/js/empresa.js` (veja [`docs/CONFORMIDADE.md`](docs/CONFORMIDADE.md)); emissão de nota fiscal não está incluída.
- Sincronização/licenças usam Workers KV (consistência eventual; plano gratuito ≈ 1.000 gravações/dia). Quem perder o código de sincronização perde a cópia na nuvem.
- Conteúdo salvo apenas no navegador: limpar os dados do site apaga os livros. Faça backup.
