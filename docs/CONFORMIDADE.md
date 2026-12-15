# Conformidade (LGPD, CDC e boas práticas)

Situação da checklist de conformidade no Escriba. Os textos legais são **rascunhos para revisão de advogado**.

## Antes de publicar: preencha

Tudo fica em **`public/js/empresa.js`** e aparece no rodapé de todas as páginas, nos Termos e na Política:

| Marcador | Campo |
|---|---|
| `[RAZÃO SOCIAL]` | `razaoSocial` |
| `[CNPJ]` | `cnpj` |
| `[ENDEREÇO COMPLETO]` | `endereco` |
| `[E-MAIL DE CONTATO]` | `email` (vira link `mailto:` e aparece na tela de compra para pedir reembolso) |
| `[NOME DO ENCARREGADO DE DADOS]` | `encarregado` (LGPD, art. 41) |
| `[CIDADE/UF DO FORO]` | `foro` |

Os textos também têm trechos marcados com `[REVISAR …]` e `[CONFERIR …]` para o advogado (prazos de guarda, estorno, transferência internacional, preço configurado).
Quando o texto dos termos mudar, atualize `TERMOS_VERSAO` em `empresa.js`.

## Checklist

| Item | Onde | Situação |
|---|---|---|
| Política de privacidade | `public/privacidade.html` | Controlador, encarregado, dados × finalidade × base legal × retenção, operadores, transferência internacional, segurança, direitos do art. 18 |
| Termos de uso e cookies | `public/termos.html`, seção 5 de `privacidade.html` | `legal.html` virou índice para não quebrar links antigos |
| Banner de cookies | — | Não se aplica: o Escriba não grava cookies nem usa rastreadores. A política explica o armazenamento local, chave por chave |
| Dados da empresa no rodapé | todas as páginas | Preenchidos a partir de `empresa.js` |
| Preço e renovação | landing (`#custo`), tela de compra, termos | Preço e prazo vêm do servidor (`/api/health`); "pagamento único, sem renovação automática" |
| Cancelar visível | FAQ, termos | Não há assinatura; a FAQ explica isso e como remover a licença do aparelho |
| FAQ de reembolso | landing (`#duvidas`), termos (`#reembolso`), tela de compra | 7 dias (CDC, art. 49), como pedir e como o valor volta |
| Checkbox de consentimento | tela de compra do Passe Pro | Botão só habilita com a caixa marcada; a versão aceita fica no navegador e no pedido (`terms` no KV) |
| Transparência de coleta | aviso no estúdio, configurações de IA, política, FAQ | O aviso aparece até a pessoa clicar em "Entendi" |
| Analytics/pixel só após consentimento | `tests/legal.test.mjs` | Nenhum rastreador; o teste falha se algum script de rastreamento for adicionado |
| RLS / regras de banco | — | Não se aplica: não há banco SQL. O KV só é acessado pelo Worker; a sincronização exige token derivado do código e guarda dados cifrados no aparelho |

## Documentos de segurança e privacidade relacionados

- [`SEGURANCA.md`](SEGURANCA.md): auditoria, vulnerabilidades, correções, testes e status honesto por requisito.
- [`INCIDENTES.md`](INCIDENTES.md): plano de resposta a incidentes (comunicação à ANPD sujeita a validação jurídica).
- [`LGPD-MAPA-DADOS.md`](LGPD-MAPA-DADOS.md): matriz de dados, operadores, direitos e retenção.

Atualização: as fontes (Fraunces e IBM Plex) agora são servidas pelo próprio site (`public/css/fonts.css`), sem requisição ao Google Fonts. Nenhum domínio de terceiros é contatado pelas páginas; o teste E2E verifica isso.

## Regra para o futuro

Se um dia entrar Google Analytics, Meta Pixel, Cloudflare Web Analytics ou similar: crie um banner que permita recusar, carregue o script só depois do "aceito", atualize a seção 5 da política e ajuste o teste `nenhum rastreador…`.
