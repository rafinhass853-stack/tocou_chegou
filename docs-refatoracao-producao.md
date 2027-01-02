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
