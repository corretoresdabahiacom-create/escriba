# Mapa de tratamento de dados pessoais (LGPD)

Inventário do que o Escriba realmente coleta e guarda, conferido com o código em 15/12/2026. **Bases legais, prazos e papéis (controlador/operador) são propostas técnicas a validar por advogado.** Texto ao público: `public/privacidade.html`.

Controlador: dados em `public/js/empresa.js` (hoje com marcadores `[…]` a preencher). Encarregado: mesmo arquivo.

## 1. Matriz

| Dado | Finalidade | Necessidade | Base legal proposta (art. 7º) | Onde fica | Retenção | Compartilhado com | Proteção | Como eliminar |
|---|---|---|---|---|---|---|---|---|
| Livros, briefing, capítulos, capa, preferências (podem conter dado pessoal que a pessoa escrever) | Fazer o estúdio funcionar | Essencial | V (execução do serviço pedido) | `localStorage` do navegador (`escriba.v1.*`) | Até a pessoa apagar | Ninguém | Fica no aparelho; saída de IA escapada; CSP | "Meus livros" → excluir; ou limpar dados do site |
| Texto enviado à IA (briefing, resumos, capítulo em edição) | Gerar a resposta pedida | Essencial | V | Memória do Worker durante a requisição; **não é gravado pelo Escriba** | Só durante a requisição; provedor tem retenção própria | Provedor de IA escolhido (Groq, Google, OpenRouter, Anthropic, Cloudflare Workers AI) | HTTPS; chaves só em secrets; erros filtrados | Não há cópia nossa; retenção do provedor segue a política dele |
| Chave de API própria (opcional) | Chamar o provedor com a cota da pessoa | Opcional | V | `sessionStorage` (padrão) ou `localStorage` (se "Lembrar") | Até fechar a aba / até apagar | Provedor escolhido (a cada chamada) | Nunca gravada no servidor (teste); removida de mensagens de erro | Limpar a chave nas configurações |
| Endereço IP | Limitar abuso | Necessário à segurança | IX (legítimo interesse; avaliação a documentar) | Memória do Worker (~10 min). A Cloudflare também processa o IP para entregar o site | ~10 min no Escriba | Cloudflare (hospedagem) | Sem gravação em banco; sem logs | Automático |
| Cópia sincronizada (opcional) | Levar livros a outro aparelho | Opcional | V | Workers KV, chave `sync:<id>`; **blob cifrado no navegador (AES-GCM)** | ~13 meses sem uso; renovada a cada gravação | Cloudflare (hospedagem do KV) | Servidor não lê o conteúdo nem o código; token só em hash; limites por IP | "Apagar cópia na nuvem" (DELETE) |
| Código de sincronização | Cifrar e identificar o cofre | Opcional | V | `localStorage` (`escriba.v1.sync`) | Até desconectar | Ninguém | 125 bits; PBKDF2-SHA256 150 mil iterações | "Desconectar este aparelho" |
| Pedido do Passe Pro: id do pedido, id do pagamento, datas, validade, status, versão e data do aceite dos termos | Liberar a licença, provar compra e aceite, atender reembolso | Essencial para a compra | V e II (obrigação legal) | Workers KV, chaves `order:<id>` e `lic:<código>` | Pedido pendente 7 dias; pago 90 dias; licença até 60 dias após vencer [REVISAR prazo fiscal/consumidor] | Mercado Pago (processador), Cloudflare | Webhook com assinatura e reconsulta do pagamento; limites; sem dados de cartão | Pedido por e-mail ao contato (manual) |
| Licença do Passe Pro (`ESC-XXXX-…`) | Validar o plano | Essencial para o plano | V | `localStorage` (`escriba.v1.license`) e KV | Até remover / vencer | Ninguém | Código aleatório de 80 bits; consulta com limite | "Remover deste aparelho" |
| Dados do pagador (nome, CPF, e-mail, meio de pagamento) | Processar o pagamento | Essencial | V | **Só no Mercado Pago**; o Escriba não recebe | Conforme o Mercado Pago | Mercado Pago | — | Pedido ao Mercado Pago |
| Mensagens enviadas ao contato por e-mail | Atender pedidos e titulares | Necessário | V, VI | Caixa de e-mail do responsável | O necessário para atender e comprovar | — | Acesso restrito, MFA na conta de e-mail | Pedido ao encarregado |

Não coletados: nome, e-mail ou telefone de usuários do estúdio; localização; identificadores de dispositivo; dados de menores de forma intencional; cookies; analytics; pixels; gravação de sessão.

## 2. Terceiros e transferência internacional

| Fornecedor | Papel provável | Dados | Observações |
|---|---|---|---|
| Cloudflare | Operador (hospedagem, KV, Workers AI) | IP, requisições, blobs cifrados, pedidos/licenças | Dados podem ser tratados fora do Brasil |
| Groq, Google (Gemini), OpenRouter, Anthropic | Operadores ou controladores independentes, conforme o contrato | Texto da geração | A pessoa escolhe/usa a chave; retenção segue a política de cada um; transferência internacional |
| Mercado Pago | Controlador independente (pagamento) | Dados do pagador; id do pedido/pagamento | Notifica o Escriba por webhook |
| GitHub | Operador do código | Código, sem dados de usuários | — |

**A fazer:** conferir contratos/termos de tratamento de dados de cada fornecedor e a base de transferência internacional (art. 33) com o advogado. Contratar um serviço não transfere a responsabilidade do Escriba.

## 3. Princípios aplicados

Finalidade e necessidade: sem contas; só o que cada recurso exige. Segurança: cifragem no navegador, hash de token, validações e limites, testes (`docs/SEGURANCA.md`). Transparência: política e FAQ descrevem cada chave de armazenamento. Prevenção: auditoria de dependências, varredura de segredos, testes automatizados. Não discriminação e decisões automatizadas: não há perfilamento nem decisão automatizada sobre pessoas.

## 4. Direitos dos titulares — como atender

| Direito (art. 18) | Como |
|---|---|
| Confirmação e acesso | Dados do estúdio estão com a própria pessoa (backup JSON). Pedidos/pagamentos: o encarregado busca por id do pedido ou licença no KV e responde por e-mail |
| Correção | Livros: editar. Pedidos: contato |
| Eliminação/anonimização | Apagar livros e cópia na nuvem no app; remover licença; pedido ao contato para apagar `order:`/`lic:` (respeitando guarda legal) |
| Portabilidade | Backup JSON e exportações EPUB/PDF/DOCX/HTML/Markdown |
| Informação sobre compartilhamento | Seção 4 da política |
| Revogação de consentimento | Não há tratamento baseado em consentimento hoje; se entrar (ex.: analytics), registrar titular, finalidade, texto, versão, data e ação |

Atendimento: e-mail do encarregado, protocolo = data + id do pedido/licença, prazo declarado de 15 dias [validar], histórico no registro de atendimentos privado.

## 5. Crianças e adolescentes

Serviço não direcionado a menores de 18 anos; compra por adulto. Não há cadastro nem verificação de idade. Se o público mudar, reavaliar o art. 14.

## 6. Quando mudar este mapa

Sempre que: um novo provedor de IA ou serviço entrar; qualquer script de terceiros, analytics ou pixel for adicionado; novas chaves de `localStorage`; novos campos em `order:`/`lic:`; mudanças de retenção. Atualize também `public/privacidade.html` e `TERMOS_VERSAO`.
