# Plano de resposta a incidentes de segurança

Procedimento para quando houver suspeita ou confirmação de incidente com o Escriba. **Rascunho técnico: o enquadramento legal, os prazos e os modelos de comunicação devem ser validados por advogado ou pelo encarregado antes do primeiro uso.** Este plano nunca foi exercitado em um incidente real; faça um simulado pelo menos uma vez por ano.

## 1. O que é incidente aqui

Qualquer evento que comprometa a confidencialidade, a integridade ou a disponibilidade de: segredos (chaves de IA, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, token da Cloudflare, acesso ao GitHub), licenças e pedidos no KV, blobs cifrados de sincronização, ou o código publicado (deploy adulterado).

Dados pessoais tratados pelo Escriba são poucos (ver `LGPD-MAPA-DADOS.md`): identificadores de pedido/pagamento, licença e IP temporário. Os livros ficam no navegador ou cifrados no KV; o servidor não consegue lê-los.

## 2. Papéis

| Papel | Quem | Responsabilidade |
|---|---|---|
| Responsável pelo incidente | [preencher] | Coordena, decide contenção, registra |
| Encarregado de dados (LGPD, art. 41) | valor de `encarregado` em `public/js/empresa.js` | Avalia comunicação à ANPD e aos titulares |
| Apoio jurídico | [preencher] | Valida comunicações e prazos |
| Apoio técnico | [preencher] | Investigação e correção |

## 3. Detecção — sinais para vigiar

O Escriba **não tem monitoramento automático nem alertas**. A detecção é manual ou vem de terceiros. Fontes:

- E-mails de segurança do GitHub (secret scanning, Dependabot), da Cloudflare e do Mercado Pago.
- Painel da Cloudflare: picos de requisições em `/api/*`, erros 429/5xx, uso de KV perto da cota, uso de Workers AI/chaves de provedores acima do normal.
- Painel do Mercado Pago: pagamentos ou reembolsos inesperados, notificações de login em local novo.
- Relatos de usuários (licença que não funciona, cobrança desconhecida, livro "sumindo").
- Alterações inesperadas em `.github/workflows`, no `wrangler.toml` ou em *secrets* (histórico de auditoria do GitHub/Cloudflare).

Recomendado (ainda não existe): alertas de uso e de cobrança na Cloudflare e nos provedores de IA.

## 4. Classificação

| Nível | Exemplos | Prazo para iniciar a contenção |
|---|---|---|
| Crítico | Segredo de pagamento ou token da Cloudflare vazado; deploy adulterado; licenças emitidas sem pagamento | Imediato (horas) |
| Alto | Chave de provedor de IA vazada; KV indisponível ou apagado; abuso que derruba o serviço | Mesmo dia |
| Médio | Abuso de limite de uso; vulnerabilidade reportada sem exploração conhecida | Até 3 dias |
| Baixo | Falso positivo; tentativa bloqueada | Registrar |

## 5. Contenção (primeiras ações)

1. **Segredo vazado:** revogue e gere outro no emissor (Mercado Pago, provedor de IA, Cloudflare, GitHub); atualize com `npx wrangler secret put NOME`; refaça o deploy. Depois confira o uso recente.
2. **Pagamento/licença indevida:** revogue as licenças afetadas (chave `lic:<código>` com `revoked: true` no KV) e confira os pagamentos no Mercado Pago.
3. **Deploy adulterado:** reverta para o último commit confiável (`git revert` + deploy; ou `wrangler rollback`), troque credenciais de deploy e revise acessos.
4. **Abuso de volume:** ative/ajuste a regra de Rate Limiting da Cloudflare; defina `ACCESS_CODE` temporariamente.
5. **Indisponibilidade do KV:** o app segue funcionando sem sincronização/cobrança; avise os usuários no site.
6. **Preserve evidências antes de limpar:** exporte logs de auditoria (GitHub, Cloudflare, Mercado Pago), anote horários, commits, IDs de pedido; não apague registros.

## 6. Investigação e recuperação

Defina: o que foi acessado ou alterado, desde quando, por qual caminho, quais titulares e dados foram afetados e se há risco ou dano relevante. Corrija a **causa raiz** (não só o sintoma), adicione um teste em `tests/security.test.mjs` que falharia antes da correção e registre a lição aprendida. Restaure o serviço e confirme com o E2E e com os testes.

## 7. Comunicação

**Avaliação imediata:** se o incidente puder acarretar risco ou dano relevante aos titulares, o encarregado deve iniciar o procedimento de comunicação à ANPD e aos titulares (LGPD, art. 48). Pela Resolução CD/ANPD nº 15/2024, o prazo de comunicação é de **3 dias úteis** contados do conhecimento de que o incidente afetou dados pessoais com esse risco **[confirmar prazo, forma e hipóteses com advogado]**. Não espere terminar a investigação para começar: comunique o que já se sabe e complemente depois.

Checklist de comunicação (a preencher e validar pelo jurídico antes de enviar; nada é enviado automaticamente):

- [ ] Natureza do incidente e dados afetados (categorias e, se possível, quantidade de titulares).
- [ ] Data e hora do incidente e de quando tomamos conhecimento.
- [ ] Riscos e consequências possíveis para os titulares.
- [ ] Medidas já tomadas e as que serão tomadas.
- [ ] Medidas que os titulares podem tomar (ex.: pedir a revogação da licença, trocar senhas de outros serviços se algo foi exposto).
- [ ] Contato do encarregado: `[e-mail do encarregado]`.
- [ ] Parceiros a avisar: Mercado Pago (se o token ou pagamentos foram afetados), Cloudflare, provedores de IA (se chaves vazaram).

Modelo curto para titulares (ajustar): "Em [data] identificamos [descrição simples]. Foram afetados [dados]. Já [medidas]. Você pode [orientações]. Para dúvidas, fale com [encarregado/e-mail]."

## 8. Registro de incidentes

Mantenha um registro de **todo** incidente, comunicado ou não, por **pelo menos 5 anos** **[confirmar com a Resolução CD/ANPD nº 15/2024]**, em local privado e de acesso restrito. Campos: data/hora de detecção, descrição, dados e titulares afetados, causa, medidas, decisão sobre comunicar (e justificativa), datas de envio, responsável, lições e correções (link do commit/PR).

## 9. Depois do incidente

Revisão em até 15 dias: o que falhou, o que funcionou, o que mudar neste plano, em `docs/SEGURANCA.md` e nos testes. Atualize a Política de privacidade se algo mudar na forma de tratar dados.
