# Auditoria de segurança e privacidade — Escriba

Auditoria feita em 15/12/2026 sobre o código do repositório (Worker, front-end, CI, dependências). **Não é um teste de invasão externo** nem certificação: reduz risco e deixa evidência. Nada aqui promete segurança absoluta ou imunidade jurídica.

## 1. Arquitetura que foi auditada

| Camada | O que existe de fato |
|---|---|
| Front-end | HTML/CSS/JS estático sem build. Livros em `localStorage` do navegador. Sem cookies, sem analytics, sem pixels |
| Backend | 1 Cloudflare Worker (`src/`): `/api/generate` (proxy de IA), `/api/sync/*` (cofre cifrado), `/api/billing/*` (Mercado Pago) |
| Armazenamento | Workers KV (binding `SYNC`): `sync:` (blob cifrado), `order:`, `lic:`. **Não há SQL, Supabase, RLS, contas, senhas nem sessões** |
| Terceiros | Cloudflare (hospedagem, KV, Workers AI), provedores de IA (Groq, Google, OpenRouter, Anthropic), Mercado Pago |
| Pipeline | GitHub Actions → testes → deploy Cloudflare/GitHub Pages |

Os blocos do roteiro de auditoria que pressupõem contas, senhas, MFA de usuário, RLS e painel administrativo **não se aplicam** a esta arquitetura; a seção 5 diz o que foi feito no lugar.

## 2. Diagnóstico original

| # | Achado | Gravidade | Prob. | Impacto | Prioridade | Situação |
|---|---|---|---|---|---|---|
| S1 | `jspdf` 2.5.2 no navegador, com 12 avisos no `npm audit` (1 crítico; os caminhos explorados — AcroForm, addJS, HTML em nova janela, GIF/BMP — não são usados pelo Escriba) | Alta (versão) / Baixa (exploração real) | Baixa | Médio | P1 | **Corrigido**: jsPDF 4.2.1 (PDF validado: texto e páginas idênticos) |
| S2 | `wrangler`/`miniflare`/`ws` vulneráveis (DoS de memória) — só ferramenta de desenvolvimento | Alta (versão) / Baixa | Baixa | Baixo | P2 | **Corrigido**: wrangler 4.173.1; `npm audit` = 0 |
| S3 | Licenças falsas em `x-license` custavam 1 leitura de KV cada, sem limite: um atacante poderia esgotar a cota de leituras do KV | Média | Média | Médio (sync e cobrança param) | P1 | **Corrigido**: limite por IP antes da consulta (teste) |
| S4 | `/api/billing/license` e `/api/billing/webhook` sem limite de requisições | Média | Média | Médio | P1 | **Corrigido** (teste) |
| S5 | `x-access-code` comparado com `!==` (não é tempo constante) | Baixa | Baixa | Médio | P3 | **Corrigido** (`safeEqual`) |
| S6 | Nome do modelo aceitava `..`, `//`, `?`, `#`: chegava ao provedor (Gemini o usa no caminho da URL, com a chave do servidor) | Média | Baixa | Médio | P2 | **Corrigido**: lista de caracteres permitida; teste com 7 entradas hostis |
| S7 | Mensagens de erro de provedores podiam repetir trechos que continham chaves | Baixa | Baixa | Alto | P2 | **Corrigido**: `scrub()` remove chaves do servidor e a chave própria do usuário (teste) |
| S8 | API sem HSTS, `X-Frame-Options` e CSP; site sem HSTS, `object-src`, COOP | Baixa | Baixa | Baixo | P3 | **Corrigido** (testes de cabeçalhos) |
| S9 | Fontes carregadas do Google Fonts: o IP de cada visitante ia ao Google (a própria política já admitia isso) | Média (privacidade) | Alta | Médio | P1 | **Corrigido**: fontes hospedadas em `public/vendor/fonts` (licença OFL); CSP sem Google; política atualizada; teste proíbe voltar |
| S10 | Sem auditoria de dependências, sem Dependabot e sem varredura de segredos no CI | Média | — | — | P2 | **Corrigido**: `npm audit --audit-level=high` no CI, `dependabot.yml`, teste de varredura de segredos |
| S11 | Código de sincronização e licença ficam em `localStorage` (script injetado leria) | Média | Baixa | Alto | P2 | **Risco residual aceito**: não há contas; CSP `script-src 'self'` sem inline/eval, nenhuma execução dinâmica no código (teste) e E2E de XSS. Remover exigiria pedir o código a cada visita |
| S12 | Limitador de requisições é em memória, por instância do Worker (best-effort) | Média | Média | Médio | P2 | **Pendência externa**: criar regra de Rate Limiting no painel da Cloudflare (ver seção 6) |
| S13 | Quem criar pedidos/gravações em massa pode esgotar as ~1.000 gravações/dia do KV gratuito (sync e licenças ficam indisponíveis) | Média | Média | Médio (disponibilidade, não vazamento) | P2 | **Pendência externa**: mesma regra de Rate Limiting; Turnstile se houver abuso real |
| S14 | GitHub Pages não aplica `_headers` (sem CSP/HSTS no deploy estático) | Baixa | — | — | P3 | **Risco residual**: use o Worker como endereço principal |
| S15 | Webhook sem `MP_WEBHOOK_SECRET` ainda é seguro (o pagamento é reconsultado na API do MP), mas qualquer um pode provocar consultas | Baixa | Média | Baixo | P3 | Mitigado por limite; **configure o segredo** |
| S16 | Não existe backup do KV | Média | Baixa | Médio | P3 | **Não corrigido**: ver seção 7 |

Sem achados: segredos no repositório (varredura por padrões e histórico), SQL injection (não há SQL), XSS (saída de IA sempre escapada; teste E2E), SSRF (hosts fixos), CORS (mesma origem por padrão), IDOR no cofre de sincronização (testado).

## 3. O que foi implementado

Arquivos: `src/util.js`, `src/worker.js`, `src/billing.js`, `public/_headers`, `public/css/fonts.css`, `public/vendor/fonts/*`, `public/vendor/jspdf.umd.min.js`, `public/*.html` (fontes locais), `public/privacidade.html` e `termos.html` (versão `2026-12-15`), `public/js/empresa.js`, `package.json`/`package-lock.json`, `.github/workflows/ci-deploy.yml`, `.github/dependabot.yml`, `tests/security.test.mjs`.
Migrations de banco: **nenhuma** (não há banco SQL). Políticas RLS: **nenhuma** (não se aplica).

## 4. Testes executados (resultado real)

`npm test`: 71 testes, 71 aprovados (inclui `tests/security.test.mjs`, 17 testes). `npm audit`: 0 vulnerabilidades. E2E em navegador real: ver o resultado no relatório final do commit/CI.

`tests/security.test.mjs` cobre: cabeçalhos da API e do site; CSP; páginas sem script/estilo/fonte de terceiros e sem script inline; código de acesso; esgotamento do KV por licença falsa; limites de licença e webhook; **IDOR/BOLA** (token de um cofre não lê, altera nem apaga outro); entradas hostis (ids, traversal, base64 inválido, JSON inválido, 4 MB); mass assignment (`rev`/`tokenHash` do cliente ignorados; o servidor guarda só o hash do token); o servidor não guarda nada legível; rotas/métodos; vazamento de segredos em erros; chave própria nunca gravada; SSRF e nome de modelo; varredura de segredos em todos os arquivos versionados; ausência de `console.*` no servidor; ausência de `eval`/`new Function`.
Os testes de cobrança (`tests/billing.test.mjs`) cobrem assinatura do webhook, reconsulta do pagamento, valor menor, idempotência e reembolso.

## 5. Equivalentes à lista do roteiro, para esta arquitetura

| Tema do roteiro | No Escriba |
|---|---|
| Senhas, recuperação, MFA, sessões, dispositivos | Não há contas. O acesso ao cofre sincronizado é um código de 125 bits (PBKDF2-SHA256, 150 mil iterações → chave AES-GCM + token). O servidor guarda só o hash do token |
| RLS e isolamento entre clientes | O isolamento é por identificador e token derivados do código; testado contra IDOR. Dados do cofre são cifrados no navegador |
| Credenciais | Chaves em secrets do Worker; nenhuma no repositório (teste) nem no front-end; chave própria do usuário só na sessão por padrão e nunca gravada no servidor |
| Logs | O Worker não registra nada (teste: sem `console.*`). Não habilitamos logs persistentes na Cloudflare |
| Administração | Não há painel administrativo. O "admin" é quem acessa Cloudflare, GitHub e Mercado Pago: ver seção 6 |

## 6. Depende de configuração sua (fora do código)

1. **MFA** (chave física ou app) em GitHub, Cloudflare e Mercado Pago; sem contas compartilhadas.
2. **GitHub** → Settings → Branches: proteger `main` (PR obrigatório, testes obrigatórios, sem force-push); ativar *Secret scanning* e *Push protection*; ativar *Dependabot alerts*.
3. **Token da Cloudflare** com o menor escopo possível (Workers Scripts: Edit, Workers KV Storage: Edit) e, se possível, restrito à conta; trocar o token se houver suspeita de vazamento.
4. **Cloudflare Rate Limiting** (existe regra gratuita): limitar `/api/*` por IP (por exemplo 60 requisições/minuto) — resolve S12 e S13.
5. Definir `MP_WEBHOOK_SECRET` e `MP_ACCESS_TOKEN` como *secrets*; rotacionar o token do Mercado Pago a cada troca de pessoas com acesso.
6. Preencher `public/js/empresa.js` (razão social, CNPJ, endereço, e-mail, encarregado, foro).

## 7. Backups

O KV da Cloudflare não tem backup nem recuperação por ponto no tempo. Perder o KV significa perder licenças ativas e cópias sincronizadas (os livros continuam nos navegadores). Mitigação atual: cada pagamento existe no Mercado Pago, de onde uma licença pode ser reemitida manualmente; a sincronização se refaz a partir de qualquer aparelho. **Nenhum teste de restauração foi feito, porque não existe backup.** Se o volume de vendas crescer, exporte periodicamente as chaves `lic:` e `order:` (Cloudflare API) para um local privado e cifrado.

## 8. Critérios de aceitação

| Requisito | Situação | Evidência | Pendência |
|---|---|---|---|
| RLS | NÃO APLICÁVEL | Não há banco SQL/Supabase | — |
| Isolamento entre usuários | APROVADO | Teste de IDOR/BOLA do cofre (`security.test.mjs`) | Revisar se um dia houver contas |
| Senhas | NÃO APLICÁVEL | Não há contas nem senhas | — |
| Sessões | NÃO APLICÁVEL | Sem cookies nem sessões; licença/código em `localStorage` (S11) | Risco residual documentado |
| MFA | NÃO APLICÁVEL no app; PARCIAL na operação | Itens da seção 6 | Ativar MFA nas contas do proprietário |
| APIs | PARCIAL | Validação, limites, CORS, SSRF, mass assignment, cabeçalhos e vazamento de erros testados | Limite de requisições robusto exige regra da Cloudflare (S12/S13) |
| Segredos expostos | APROVADO | Varredura por padrões em todos os arquivos versionados; `.dev.vars` ignorado | Varredura do histórico completo do Git por ferramenta dedicada |
| Dependências | APROVADO | `npm audit` = 0; CI e Dependabot | — |
| Proteção de dados sensíveis | APROVADO | Blob cifrado no navegador (teste); token só em hash; sem logs | — |
| LGPD (política, mapa de dados, direitos) | PARCIAL | `privacidade.html`, `docs/LGPD-MAPA-DADOS.md` | **Revisão por advogado**; dados da empresa em `empresa.js` |
| Termos de uso | PARCIAL | `termos.html` | Revisão jurídica |
| Cookies / banner | APROVADO | Nenhum cookie nem rastreador (testes de conformidade); sem fontes de terceiros | Se entrar analytics, criar banner (regra em `CONFORMIDADE.md`) |
| Transparência comercial e cancelamento | PARCIAL | Preço, prazo, sem renovação, reembolso de 7 dias nos textos | Dados da empresa preenchidos; revisão jurídica |
| Exclusão e direitos do titular | PARCIAL | Remover livros, apagar cópia na nuvem e remover licença no próprio aparelho; pedidos por e-mail | Não há autoatendimento para dados de pagamento; protocolo e prazo são manuais |
| Incidentes | PARCIAL | `docs/INCIDENTES.md` | Nunca foi exercitado; não há alertas automáticos |
| Auditoria administrativa | NÃO APLICÁVEL no app | Não há painel; trilhas ficam na Cloudflare/GitHub/Mercado Pago | Conferir logs de auditoria dessas contas periodicamente |
| Backups e recuperação | REPROVADO | Não existe backup do KV (seção 7) | Decidir por exportação periódica |
| Testes de segurança aprovados | APROVADO | 71/71 unitários; E2E no relatório do commit | Teste de invasão externo não foi feito |

## 9. Riscos residuais

S11 (código/licença em `localStorage`), S12/S13 (abuso de volume até a regra da Cloudflare existir), S14 (GitHub Pages sem cabeçalhos), S16 (sem backup), eventuais falhas na integração real com o Mercado Pago (testada só com simulador), e toda a parte jurídica até a revisão profissional. Os modelos de IA e provedores podem reter o texto enviado conforme as políticas deles.

## 10. Manutenção contínua e indicadores

- A cada PR: CI roda auditoria de dependências, testes de segurança e E2E.
- Semanal: PRs do Dependabot. Mensal: conferir logs de auditoria da Cloudflare/GitHub/Mercado Pago, usuários com acesso, validade dos tokens.
- Trimestral: refazer esta auditoria (mesma tabela), testar a restauração do que existir de backup, revisar `privacidade.html` contra o que o sistema realmente coleta.
- Indicadores: vulnerabilidades altas/críticas abertas (meta 0; hoje 0), testes de segurança passando (hoje 17/17), segredos encontrados (0), tempo para corrigir alta/crítica (meta: 7 dias), pedidos de titulares respondidos no prazo.

## 11. Fora do que um desenvolvedor pode afirmar

Proteção patrimonial de sócios e desenvolvedores, enquadramento de controlador/operador, bases legais, prazos de guarda e transferência internacional dependem de advogado. Nada neste repositório afasta responsabilidade legal de ninguém; o que ele faz é reduzir o risco e deixar evidência de diligência.
