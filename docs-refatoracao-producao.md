# Tocou, Chegou — Refatoração e preparação para produção

Documento vivo por fases. Nenhuma funcionalidade é declarada pronta sem teste executado.

## Fase 1 — Auditoria e correção do CI (2027-01-02)

Estado: clone sincronizado com `origin/main` em `d950e16` (árvores idênticas antes do reset).
Testes unitários 63/63 e build verdes localmente. Integração em emulador não concluiu
neste ambiente (emulador Firestore local retornou erro interno ao carregar regras e a
execução isolada não terminou); a confirmação final é o CI no push autorizado.

### Causa do CI vermelho (commits f4b4922, 6ef200a, d950e16)

A regra "novos pedidos só Mercado Pago online" trocou os métodos do cardápio para
`pix_online/debito_online/cartao_online`, mas a preferência legada do cliente
(`formaPagamento:'pix'`) continuava sendo comparada com os métodos do cardápio em
`cadastrarClientePublico`, rejeitando o cadastro no teste de integração.
Correção: `functions/menu-domain.cjs` normaliza preferência legada
(pix→pix_online, debito→debito_online, credito→cartao_online; dinheiro/vale→sem
preferência), sem liberar pagamento direto em pedido novo. Teste unitário cobre.

### Mapa do código

- Web React/Vite: `src/main.jsx`, páginas Home/PublicMenu/Cliente (cliente),
  Dashboard/Orders/MenuManager/Deliveries/Registry/Customers/Cupons (ADM/loja),
  Motoboy (PWA), Auth. Sessões Firebase separadas por papel em `src/firebase.js`.
- Functions: `index.cjs` (entregas/motoboys/presença), `orders.cjs` (pedidos),
  `billing.cjs` (Mercado Pago, cobranças, repasses), `menu.cjs`, `customer.cjs`,
  domínios puros testáveis (`domain`, `menu-domain`, `billing-domain`, `mp-panel-domain`).
- Regras: `firestore.rules`, `storage.rules`; testes `tests/rules.test.mjs` +
  `functions/integration.test.cjs` no CI com emuladores.

### Achados para as próximas fases

1. Asaas ainda existe como código legado alcançável em `billing.cjs` (criação de
   pagamento, webhook, wallet) embora pedidos novos o rejeitem. Fase 2/3: remover
   caminhos de escrita novos, manter leitura histórica rotulada.
2. Bundle principal ~105 kB + firebase ~489 kB (gzip ~33+113 kB): Fase 7, lazy
   loading por rota já parcial (páginas divididas), revisar imports do Firebase.
3. Máquina de estados de pedidos/entregas existe de forma distribuída; Fase 4:
   consolidar transições permitidas por perfil em um domínio único testado.
4. Split 1:N (loja+motoboy+plataforma) e Payouts Pix dependem de liberação
   comercial do Mercado Pago; nada disso é presumido. Repasse nasce pendente e
   só vira pago com confirmação oficial.
5. VAPID de push web pendente (chave no Console Firebase + variável no workflow,
   ação do responsável; workflow não é editado pela integração).

## Ordem e portões

Fase 2 segurança → 3 financeiro sandbox → 4 pedidos → 5 painéis → 6 diferenciais →
7 performance/custos → 8 testes/homologação → 9 documentação/candidata.
Push para `main`/deploy e qualquer financeiro em produção exigem confirmação
explícita do Rafael em cada lote. Rollback: reverter o commit do lote (snapshot)
e republicar; dados históricos nunca são apagados/migrados sem autorização.

## Fase 2 — Segurança/auth/permissões + Asaas só leitura histórica (2027-01-02, local, aguardando confirmação p/ publicar)

Testes unitários 64/64 e build verdes. Integração em emulador não roda neste
ambiente (sem Java p/ o emulador Firestore); confirmação é o CI no push autorizado.

### Asaas: escrita removida, histórico preservado
- Removidos: criação de cliente/cobrança/QR Asaas em `criarPagamentoOnline`,
  callable `definirCarteiraLoja` (wallet da loja), helper `asaas()` e a chave
  `ASAAS_API_KEY`. `gatewayValid` só aceita `mercadopago` e `grossUp` recusa
  outro gateway — nenhuma cobrança Asaas nova nasce, nem com config legada.
- Mantido de propósito: `webhookAsaas` autenticado por token (fail-closed sem
  token) confirmando SOMENTE pagamento histórico já criado
  (`gateway==='asaas'` + gatewayId + valor exato), agora idempotente (replay
  não reescreve `pagoEm`). Leitura/rótulo "Legado" no painel ADM intactos;
  nenhum dado histórico apagado/migrado. Quando não houver mais cobrança
  Asaas pendente, o webhook pode ser excluído numa fase futura.
- Deploy: a exclusão da função `definirCarteiraLoja` pode pedir confirmação
  (`--force`) no deploy das Functions.

### Webhook Mercado Pago
- Assinatura HMAC extraída p/ domínio puro testado
  (`mpWebhookSignatureValid`): manifesto oficial + janela de frescor de
  15 min no `ts` (anti-replay). Segredo configurado + assinatura inválida =
  401 (antes, sem janela de frescor).
- Achado corrigido: evento `mp-connect`/`application.deauthorized` alterava
  vínculo (desconectava a loja) sem re-consulta à API; agora exige assinatura
  válida sempre.
- Sem `MP_WEBHOOK_SECRET`: confirmação de pagamento segue segura porque o
  estado é relido na API MP com token da loja/plataforma e conferido
  (external_reference + valor exato; no ramo payment, também `collector_id`
  = conta MP da loja quando conhecida) — o corpo do webhook nunca marca pago
  sozinho. A ausência do segredo passa a gerar log de erro
  (`webhook_mp_sem_segredo_configurado`, sem segredo no log) p/ ser corrigida
  na configuração; não foi feito fail-closed total p/ não derrubar a
  confirmação de pagamentos se o segredo ainda não estiver no ambiente.
- Idempotência: replay de webhook (MP ou Asaas) com pagamento já `pago` não
  reescreve `pagoEm` nem expira os demais métodos. Recarga já era idempotente.
- `criarPagamentoOnline` não gera cobrança p/ pedido já entregue.

### Rate limit em callables públicos que faltavam
`prepararLoginMotoboy` (30/h IP, 10/h telefone hasheado; resposta continua
genérica), `obterFotoEntrega` (60/h IP p/ emissão de URL assinada),
`validarCupomPublico` (60/h IP, 30/h loja+IP, anti-enumeração) e
`avaliarPedidoPublico` (30/h IP, 10/h celular hasheado). Pedido, pagamento,
cadastro e acesso do cliente já tinham limite.

### Auditoria sem alteração (já corretos)
- `firestore.rules`: escrita cliente negada em tudo; leitura por papel e
  propriedade (loja/motoboy/cliente só o seu; financeiro e credenciais MP só
  servidor/ADM; `ofertas` sem dado de cliente; cardápio público por slug é
  intencional — loja inativa em produção mostra cardápio sem aceitar pedido,
  e o servidor barra o pedido). `storage.rules`: tudo negado; acesso só por
  URL assinada curta do servidor.
- Auth (`role()`): acesso ativo + papel + `loginEmail` + corte por
  redefinição de senha + claim `admin` p/ ADM + entidade ativa. Sessões
  separadas por papel e slug secreto não foram tocados.
- Logs (`observability.cjs` + `logWebhook`): estruturados, sem payload, sem
  dado pessoal e sem segredo. Taxas (R$ 2,99 + R$ 1), split, OAuth e
  repasses não foram alterados.
