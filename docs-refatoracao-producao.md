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

## Fase 3 — Arquitetura financeira sandbox/conciliação (2027-01-02, local, sem publicar)

Menor lote real: conciliação somente leitura. Taxas (R$ 2,99 + R$ 1 editáveis),
split, OAuth, webhook e repasse NÃO foram alterados; nenhum dinheiro se moveu;
nenhum dado fictício em tela real.

### Entregue neste lote
- `src/reconciliation.js`: domínio puro `reconcileFinance` que cruza os
  registros existentes (pedidos, pagamentosOnline, cobrancasPlataforma,
  repassesMotoboy, webhookEventos) e classifica, sem modificar nada:
  pedido sem pagamento confirmado, pagamento duplicado (mesmo pedido ou
  mesmo gatewayId), divergência de valor (split não fecha, cobrança ≠ taxa
  do split, cobrança aberta com pagamento confirmado), cancelamento sem
  confirmação financeira (cancelado/recusado pago ou com cobrança pendente),
  reembolso pendente e contestação/chargeback (quando registrados em
  `gatewayStatus/statusProvedor`/status), pendente antigo (cobrança expirada
  ou >24h, repasse pendente/processando >24h, repasse `enviado` sem
  confirmação final), falha do provedor (pagamento `erro`, Payouts
  `falha_payout_mp`, webhook não confirmado) e inconsistência (pago sem
  gatewayId/pagoEm, cobrança `paga_gateway` sem pagamento, repasse `pago`
  sem confirmação do provedor, cobrança legada aberta, órfãos na janela).
  Severidades critica/alta/media; entrada nunca é mutada (teste cobre).
- `src/reconciliation.test.mjs` no `npm test`: cenário limpo zerado, uma
  ocorrência de cada categoria, ordenação por severidade, somente leitura.
- UI ADM: seção "Conciliação financeira — divergências" no Financeiro
  (só ADM), com filtro por categoria e aviso de janela (500 pedidos/
  pagamentos/cobranças, 200 repasses, 50 webhooks). Sem botão de corrigir:
  divergência se resolve com conferência humana/confirmação no MP, nunca
  com edição silenciosa de registro. Sem backend novo: lê coleções que as
  regras já liberam ao ADM.

### Revisão de arquitetura (estado atual, sem presumir liberação MP)
- Split hoje é 1:1: token OAuth da loja + `marketplace_fee` = taxa da
  plataforma (R$ 2,99 + R$ 1) + taxa do gateway repassada (gross-up).
  A loja recebe produtos + líquido da entrega; o motoboy NÃO é recebedor
  do split. Split 1:N (loja+motoboy+plataforma num pagamento só) não é o
  `marketplace_fee` atual: depende de produto/liberação comercial do MP
  (marketplace/split avançado) e de cada recebedor elegível com conta MP.
  Até lá, o desenho vigente é o repasse separado via Payouts a partir da
  conta MP da loja — que também depende de liberação comercial
  (`MP_PAYOUTS_ATIVO`, assinatura do corpo). Repasse nasce `pendente`,
  `enviado` não é pago, e `pago` sem gatewayId vira divergência crítica
  na conciliação. Elegibilidade a confirmar com o MP antes de qualquer
  promessa: tipo de conta da loja/motoboy, limites, tarifas de Payouts e
  quem arca com chargeback do pagamento original.
- Tarifas: percentuais do gateway editáveis no ADM (bps) com gross-up
  protegendo o líquido; a conciliação confere o fechamento centavo a
  centavo (parte loja + plataforma + gateway = total). Tarifa real cobrada
  pelo MP pode diferir da configurada (promoções, parcelamento, prazo de
  liberação): a conferência fina é contra `fee_details` do painel MP por
  loja (já exibido) e, quando liberado, relatório de conciliação do MP.
- Cancelamento/reembolso/chargeback: NÃO há fluxo de reembolso
  implementado. Cancelar pedido pago hoje só muda status/cobrança aberta;
  o dinheiro não volta sozinho e a conciliação aponta como crítica.
  Webhook MP só confirma aprovação (relendo a API); evento de
  estorno/chargeback não é ingerido — aparece no painel MP da loja
  (payments search) e, se registrado, na conciliação. Próximo lote
  financeiro (com confirmação do Rafael): endpoint de reembolso via API
  MP com idempotência + estados `reembolso_pendente/confirmado`, ingestão
  de status refunded/charged_back/in_mediation e regra de quem arca
  (loja x plataforma) antes de ligar em produção.
- Confirmação de recebimento: pagamento só vira `pago` por webhook com
  re-consulta à API MP (external_reference + valor exato + coletor quando
  conhecido), idempotente (Fase 2). Liberação do saldo na conta da loja
  (`money_release_date`) é do MP e aparece no painel da loja; "pago" aqui
  não significa "liberado para saque".
- OAuth: conexão por loja com state hasheado (15 min), identidade
  conferida em users/me, troca com confirmação, desconexão manual e
  revogação via webhook `application.deauthorized` autenticado (Fase 2).
  Lacuna: refresh token é guardado mas não há renovação automática nem
  `expires_in` registrado; token expirado/revogado aparece como
  "não reconheceu a conexão" no verificar/painel e exige reconectar.
  Lote futuro: registrar expiração, renovar com refresh token antes de
  criar cobrança e alertar loja desconectada (sem expor token).
- Separação contábil vigente: `pagamentosOnline` (cliente→loja/plataforma),
  `cobrancasPlataforma`+`fechamentosPlataforma` (taxa devida/baixa),
  `repassesMotoboy` (líquido do motoboy), `lancamentos` (livro-razão),
  `recargasSaldo` (histórico do modelo antigo), `webhookEventos` (trilha).
  Dinheiro de cliente nunca é saldo da plataforma; taxa só baixa como
  `paga_gateway` com pagamento confirmado ou baixa manual auditada.

### Sandbox / dependências MP (checklist antes de dinheiro real)
1. Contas de teste MP (vendedor loja, comprador, plataforma) e app em
   modo teste; secrets de teste separados dos de produção.
2. Ponta a ponta sandbox: conectar loja → Pix/débito/crédito aprovados e
   recusados → webhook confirma uma vez só (replay) → split confere
   centavo a centavo → conciliação zerada no cenário limpo.
3. Cancelar pedido pago em sandbox e confirmar o comportamento real do
   MP (sem reembolso automático hoje) antes de desenhar o fluxo.
4. Payouts/split 1:N: só após liberação comercial escrita do MP;
   validar elegibilidade de loja/motoboy, tarifas e assinatura.
5. Relatórios de conciliação do MP (dinheiro liberado/em conta): avaliar
   ingestão periódica p/ conciliar além da janela do painel e detectar
   estorno/chargeback sem depender de abertura manual do painel da loja.

## Fase 4 — máquina de estados (preparada local, aguardando confirmação)
- `functions/order-state.cjs`: transições e papéis por transição centralizados; `orders.cjs` consome a tabela única. Regressão de status barrada, terminais sem saída.
- Estado canônico do brief derivado de `status` + `pagamentoOnline.status` sem migração: aguardando pagamento/análise, aguardando estabelecimento, aceito, preparação, pronto, em entrega, entregue, cancelado, reembolso solicitado/reembolsado/contestação.
- Pendente nomeado: fluxo de reembolso e ingestão de estorno/chargeback ainda não existem; cancelamento de pedido pago sinaliza reembolso solicitado na derivação, sem movimentar dinheiro.

## Fase 5 — evolução dos quatro painéis (preparada local, aguardando confirmação)
- `src/panelInsights.js` (+ teste no `npm test`): indicadores puros derivados
  só dos registros já carregados, com janela rotulada na tela; cancelado/
  recusado fora de ticket/mais vendidos; CSV sem dado pessoal e, no motoboy,
  só o líquido dele.
- ADM: resumo executivo (7 dias, ticket, cancelamento, lojas ativas/carregadas,
  ranking de lojas da janela de 200 pedidos, CSV) e erro da consulta de pedidos
  agora aparece no aviso (antes ficava de fora).
- Loja: dashboard com pedidos de hoje/ticket/cancelados (100 últimos); Pedidos
  com mais vendidos da janela + CSV sem dados do cliente; Cardápio com
  qualidade (ativos/categorias/sem foto/sem preço/esgotados).
- Cliente: resumo (pedidos/entregues/total em entregues/favoritos, até 50) e
  estados carregando/erro/vazio distintos (antes erro parecia "nenhum pedido").
- Motoboy: histórico com hoje/7 dias (entregas e líquido), estados
  carregando/erro/vazio, CSV do próprio histórico e janela rotulada.
- Vitrine (Home): contagem de resultados com `aria-live`.
- Fora deste lote (precisa backend/decisão): ranking público de mais vendidos
  (exige agregação no servidor sem expor pedidos), relatórios históricos além
  da janela carregada (consulta paginada/agregada), metas/benchmarks e
  qualquer mudança em taxas/split/OAuth/webhook/repasse/permissões.

## Fase 6 — diferenciais competitivos viáveis (preparada local, aguardando confirmação)
- Já existiam e foram preservados: cupons (loja/ADM), combos, promoções com
  dia/horário, favoritos, pedir de novo, retirada, avaliações verificadas,
  PWA instalável e transparência de taxas no checkout.
- Novo sem custo e sem backend: vitrine ordenável (relevância, avaliação
  real, itens, nome) e filtro "só com promoção ativa" usando a promoção
  vigente de verdade, com selo na loja.
- Compartilhar cardápio (Web Share no celular, copiar link no resto) com
  retorno na tela — indicação orgânica, sem recompensa nem abuso.
- Carrinho salvo no aparelho conferido ao reabrir: item que saiu do
  cardápio ou esgotou é removido com aviso, quantidade limitada e
  adicionais validados contra o cardápio atual.
- Fora deste lote (precisa decisão/backend/custo): fidelidade com pontos,
  agendamento de pedido, indicação com recompensa, recomendações
  personalizadas, modo escuro completo e push (VAPID pendente do Rafael).
  Nenhuma mudança em taxas/split/OAuth/webhook/repasse/permissões.

## Fase 7 — performance e custos Firebase (preparada local, aguardando confirmação)
- Cardápio público e PWA do motoboy viraram rotas sob demanda (lazy):
  chunk inicial caiu de 112,8 kB para 41,9 kB (gzip 36,0 → 14,5 kB);
  quem abre a vitrine não baixa cardápio/motoboy/mapas antes da hora.
  Firebase (489 kB) e React (263 kB) seguem em chunks próprios com cache
  imutável de 1 ano já configurado no hosting.
- Polling pausa com a aba oculta (pagamento Pix 5s, rastreio cliente 15s,
  rastreio loja 20s, mapa operacional 30s): menos invocações de Functions
  sem mudar o comportamento com a aba visível; listener de pedidos da loja
  (alerta sonoro) NÃO pausa de propósito.
- Biblioteca de fotos da loja (até 400 imagens) com loading lazy.
- Auditoria de consultas: toda leitura em tela passa por useRecords com
  limit (20–500) ou documento único; vitrine limita 500 lojas ativas
  (meta total 410) lendo a projeção pública, sem coleção privada.
- Fora deste lote: projeção enxuta da vitrine sem produtos (exige campo
  novo na projeção + backfill), paginação histórica além da janela,
  App Check e redução do chunk Firebase (troca de SDK/majors na Fase 8+).
  Nenhuma mudança em taxas/split/OAuth/webhook/repasse/permissões.

## Fase 8 — testes e homologação

Matriz honesta do que foi executado nesta refatoração:
- Unitários (`npm test`): 76/76 verdes em 2027-01-02, cobrindo domínios de
  pedido/pagamento/cardápio, máquina de estados, conciliação, painéis,
  descoberta da vitrine, presença, ícones, rotas de acesso e credenciais.
- Build de produção (`npm run build`): verde; chunk inicial 41,9 kB.
- Integração emulador (Firestore/Auth/Storage) + regras: roda no CI a cada
  push (job validate) — verde nos runs das Fases 1 a 7
  (Fase 7: run #163 success). Localmente o emulador não concluiu neste
  ambiente (sem Java/erro interno), por isso nenhuma fase declarou
  integração verde antes do CI.
- NÃO executado (não declarar pronto): ponta a ponta com dinheiro real,
  sandbox MP completo (Pix/débito/crédito aprovados e recusados, replay de
  webhook, split centavo a centavo), reembolso/chargeback, Payouts,
  push web (VAPID pendente), teste em aparelho real dos quatro perfis
  após as Fases 5-7 e carga/escala.
- Roteiro de homologação antes de abrir para lojas: loja de teste
  (Confeitaria da Bi) conecta MP da conta correta → cliente paga Pix com
  QR → loja só aceita após pago → chama motoboy sem saldo prévio →
  entrega com PIN/foto → repasse pendente com fonte MP da loja →
  conciliação zerada no ADM → conferir split nos dois painéis.

## Fase 9 — documentação e candidata à produção

Estado por fase: 1 auditoria/CI, 2 segurança/Asaas só histórico,
3 conciliação, 4 máquina de estados, 5 quatro painéis, 6 diferenciais,
7 performance — publicadas em lotes confirmados, cada uma com run verde
conferido (Fase 7: run #163 success). Este documento é o relatório
vivo: arquivos por lote nos commits, vulnerabilidades corrigidas na
Fase 2, testes na Fase 8.

Checklist de produção (pendências reais, sem maquiagem):
1. Teste real ponta a ponta com dinheiro (roteiro da Fase 8) e validação
   do split/taxa do gateway no extrato MP dos dois lados.
2. Reembolso via API MP + ingestão de estorno/chargeback (não existe).
3. Payouts Pix/split 1:N: só com liberação comercial escrita do MP;
   até lá repasse pendente e pagamento manual auditado.
4. VAPID de push web (chave Firebase + secret/variável no workflow).
5. Renovação automática de token OAuth MP e alerta de loja desconectada.
6. App Check, OTP de celular, cartão salvo na plataforma (Public Key),
   relatório de vendas histórico paginado, projeção enxuta da vitrine.
7. Termos de uso/política de privacidade como minutas p/ revisão
   profissional, domínio próprio e backup/restauração testados.
8. Ativar lojas uma a uma no ADM após contato; lojas em massa seguem
   inativas, sem acesso, até liberação.

Rollback: cada lote é um commit snapshot na main; reverter = publicar o
conteúdo anterior dos arquivos do lote (ou revert no GitHub) e aguardar
deploy verde. Dados históricos nunca foram apagados/migrados nas fases;
regras/Functions voltam junto com o código do lote. Financeiro em
produção não muda sem autorização expressa do Rafael.

## Rodada segurança/integridade (2027-01-02, LOCAL, sem deploy/push)

Correções com teste de regressão (unitário e/ou integração emulador):
1. Cobrança por pedido: reserva transacional lê os 3 métodos; outro método
   pendente/criando/incerto bloqueia cobrança pagável simultânea. Timeout
   ambíguo vira `incerto` (bloqueia 10 min) e retry reaproveita a mesma
   chave de idempotência/tentativa — sem segunda cobrança automática.
2. Reembolso: cancelar/recusar pedido pago cria `reembolsos/{pedidoId}`
   `solicitado` + `pagamentoOnline.status='reembolso_solicitado'` (nunca
   concluído). Webhook MP relê o payment: refunded/charged_back/in_mediation
   viram `reembolsado/contestado/em_mediacao` idempotentes. NÃO há chamada
   de reembolso à API MP (exige validação/sandbox e regra loja x plataforma).
3. Payouts: `enviado/incerto` não reenvia; processar consulta
   GET /v1/payouts/:id e só marca pago/falho com status final +
   referência/valor conferidos. Timeout vira `incerto`. Sem liberação
   comercial MP, segue pendente (conservador).
4. PIN: loja/ADM concluir entrega com PIN exige PIN correto (ausente/errado
   rejeita); retirada é fluxo distinto sem PIN de entrega; override só ADM
   explícito com motivo e auditoria.
5. `cancelarEntrega` libera `entregaAtualId` do entregador (plataforma e
   próprio) na mesma transação, com ou sem saldo reservado.
6. Expo: login telefone+senha igual ao PWA (hash derivado via expo-crypto,
   migração de conta antiga via prepararLoginMotoboy); sem e-mail interno
   digitado/exibido. Validação em dispositivo físico pendente.
7. Push mobile: token Expo registrado com `tipo:'expo'` (antes caía no
   ramo FCM do pushTo); placeholder EAS projectId continua bloqueando
   registro — push NÃO declarado funcionando sem projectId real + teste
   em aparelho. Web: VAPID configurado pelo responsável (workflow/secret
   fora deste lote); sem chave no build, aviso claro permanece.
8. Cadastro público de cliente: rate limit transacional IP (20/h) +
   celular/CPF hasheados (5/h). `verificarAcessoCliente` já tinha limite
   (60 IP/20 id por hora) e devolve loginEmail derivado — necessário ao
   login fácil aprovado; exposição residual documentada (App Check/OTP
   são o próximo degrau, rollout gradual).
9. Polling: cliente com backoff (5s→30s, erro dobra até 60s + aviso);
   backend de consulta 600/loja e 180/IP por hora (exige id+celular).
10. Pedido: requestId estável por assinatura do carrinho em sessionStorage
    até sucesso — retry/timeout não duplica (servidor já era idempotente).
11. Gargalos: painel MP e presenças com limit; projeção publica
    `resumoVitrine` (total/categorias/busca) e a vitrine usa o resumo com
    fallback. Coleção enxuta separada exige migração/regras — não feita.
    Restam `.get()` por filtro em fechamento/overdue/bootstrap (lotes ADM).
12. Presença: heartbeat já tinha throttle servidor 10s/expiração 2 min;
    fan-out push em lotes FCM 500/Expo 100 com log de falhas sem token.
13. Dependências: audits registrados no relatório da rodada; sem
    `audit fix --force`, sem majors em massa. Única adição: expo-crypto
    ~15.0.8 (SDK 54) p/ hash do login por telefone no Expo.

## Plano B split Mercado Pago (2027-01-02, LOCAL, sem deploy/pagamento real)

Motivo: suporte MP não confirmou `marketplace_fee` em Orders com OAuth da
loja e a doc de migração não traz equivalente a `application_fee` em
Orders. Cobrança nova de pedido saiu de Orders:
- Pix: `POST /v1/payments` token OAuth da loja, `application_fee` =
  R$ 2,99 + R$ 1 + gross-up gateway; QR/copia-e-cola de
  `point_of_interaction.transaction_data` nos mesmos campos da tela
  (`api:'payments'`, expira 30 min). Pré-requisito: chave Pix da loja
  cadastrada no MP — sem ela o MP recusa e a tela mostra o motivo.
- Cartão: Checkout Pro `POST /checkout/preferences` token OAuth da loja,
  `marketplace_fee` mesma conta, `init_point` redirect, só crédito OU só
  débito online, 1x, sem boleto/saldo (`api:'checkout_pro'`, expira 24h).
  Risco externo: disponibilidade de Preferences na aplicação/conta MP
  precisa de teste real (painel já direcionou p/ Orders uma vez).
- Orders: só histórico — webhook order, cancelamento de cobrança antiga e
  corpos legados de domínio. Recarga legada migrou p/ Preferences da
  plataforma (sem split) com webhook payment idempotente.
- Preservados: reserva transacional por pedido, idempotência por
  tentativa, `incerto` em timeout ambíguo, HMAC anti-replay, taxas/split/
  OAuth/painel/conciliação. Substituição cancela payment (PUT cancelled),
  expira preference e cancela order legada.
- Webhook payment: `notification_url` carrega `pedidoId` p/ reler com
  token da loja dona; confirma plano B só com external_reference, valor
  exato, collector_id da loja, tentativa e fee de split presente/batendo
  (fee_details); grava `gatewayPaymentId`, `feeSplitRealCentavos`,
  `taxaGatewayRealCentavos` e `liquidoLojaRealCentavos` p/ conciliação.
  Divergência não marca pago e fica registrada como `divergente`.
- Validação pendente: teste real pequeno Pix e cartão conferindo
  fee_details/net_received e saldo dos dois lados antes de declarar
  produção; Payouts/split 1:N seguem dependendo de liberação comercial.

## Economia Firestore (2027-01-02, local — aguardando publicação)

Print do Rafael: 9,3 mil leituras / 284 gravações em 24h (pico na manhã de
deploys/painéis). Em valor é centavos; o risco é escala (71 lojas, painéis
abertos o dia todo, motoboys online). Mapa dos vilões e correções:

- **Financeiro ADM** montava todas as seções ao mesmo tempo (conciliação
  500+500+500+200+50+300, gestão MP 550, repasses 400, pagamentos 850,
  cobrança 300, histórico 200, extrato 100 ≈ **4.650 leituras por abertura**,
  mais cada alteração ouvida pelos listeners). Agora é **uma seção por vez**
  (abas); abertura = extrato de 100. Loja idem (antes ≈1.000, agora 100).
- **Vitrine** ouvia `cardapiosPublicos` (documento completo com produtos/
  combos de cada loja) via listener. Agora lê uma vez a projeção enxuta
  `vitrinePublica/{slug}` (nome/foto/categoria/cidade/avaliação/resumo de
  busca/promoções, sem produtos) com cache de 5 min na sessão e fallback
  p/ a coleção antiga enquanto a migração não preenche. Bytes por visita
  caem >90%; retorno em 5 min = 0 leituras. Backfill no bootstrap do
  deploy (só grava quando difere, sem apagar o legado); publicar/
  despublicar/ativar/pausar/avaliar sincronizam o resumo.
- **Dashboard ADM**: 600 → 450 documentos iniciais (pedidos 200→100,
  entregas 100→50, presenças só `online=true`).
- **Heartbeat motoboy**: 20s → 45s (expiração continua 120s); GPS só
  publica se moveu ~50 m; wake/focus com throttle de 30s; servidor não
  regrava presença sem mudança e fresca (<40s). Por motoboy/hora:
  gravações 180 → 80 (−56%); 20 motoboys × 8h: 28,8 mil → 12,8 mil/dia.
- **Acompanhamento do cliente**: polling 15s → 30s e o rate-limit só grava
  contador em tentativa inválida (anti-enumeração preservada); consulta
  legítima id+celular não escreve mais 2 documentos por poll.
- **Mapa operacional**: 30s → 60s (cada chamada lê lojas + presenças).
- Pedidos/entregas em tempo real (listeners de operação) preservados.

Estimativa de custo (preço público aprox. US$ 0,06/100 mil leituras e
US$ 0,18/100 mil gravações): mesmo 1 milhão de leituras/dia ≈ US$ 0,60/dia;
o que pesava era abertura de painel e heartbeat, não a vitrine. Próximo
degrau se escalar: contadores agregados p/ dashboard (hoje janela rotulada)
e projeção da vitrine em documento agregado por cidade.

## Gestão de mesas do salão (2027-01-02, local — aguardando publicação)

Pedido do Rafael: estabelecimento com gestão de mesa, garçom em tablet/celular
acessando o cardápio e lançando pedidos pelo número da mesa, com painel
gerencial do estabelecimento. MVP implementado localmente, sem publicar:

- **Loja** (`/loja/mesas`, também na visão ADM da loja): abas Salão e
  comandas, Cozinha, Painel gerencial, Garçons e Mesas e configuração.
  Mesas com número único por loja, nome/área, capacidade e status
  livre/ocupada/conta pedida; configuração com taxa de serviço percentual
  (padrão 10%, 0–30%) aplicada por padrão e removível ao fechar.
- **Garçom** (`/garcom`): papel/sessão próprios, login só telefone + senha
  definidos pela loja, vinculado a uma loja. Vê as mesas, abre comanda pelo
  número, lança itens do cardápio (produtos/combos, adicionais, quantidade,
  observação), pede a conta e marca pedido pronto como entregue. Não fecha
  conta, não cancela e não vê financeiro.
- **Comanda/cozinha**: cada lançamento vira `pedidosMesa` (novo → preparando
  → pronto → entregue; cancelamento só loja/ADM com motivo, antes de pronto)
  e entra na comanda com preço recalculado no servidor pelo cardápio
  (promoções/adicionais). Abertura e lançamento são idempotentes por
  `requestId`; mesa ocupada não abre segunda comanda.
- **Fechamento**: só loja/ADM, com item pendente barrado. Pagamento é
  **presencial e apenas registrado** (dinheiro, maquininha, Pix direto na
  loja, vale, outro) — não cria cobrança Mercado Pago, taxa da plataforma
  nem `pagamentosOnline`. Delivery continua só Mercado Pago online.
- **Painel gerencial**: ocupação agora, comandas abertas/valor em aberto,
  vendas de mesa hoje, ticket médio, ranking de garçons e histórico de
  comandas (janela das últimas 200 carregadas, rotulada na tela).
- Coleções novas: `mesas`, `comandasMesa`, `pedidosMesa`, `garcons`
  (leitura loja/garçom da própria loja, escrita só servidor) + índices
  `estabelecimentoId+criadoEm`.

Plano do módulo (decisão do Rafael em 2027-01-02): **R$ 99,90/mês fixo por
loja**, sem taxa por comanda. ADM ativa/desativa por loja (trial opcional sem
cobrança) com vencimento; loja sem plano ativo vê a oferta e o servidor barra
configurar mesas/garçons, abrir comanda e lançar itens — delivery e cardápio
não são bloqueados, e comanda já aberta consegue encerrar se o plano vencer no
meio do salão. Ativar registra a mensalidade em `cobrancasPlataforma`
(`tipo:'plano_mesas'`, uma por loja+período) para o mesmo fechamento mensal e
baixa manual do ADM; nenhum pagamento automático é inventado.

Decisões pendentes do Rafael antes de escalar: divisão de conta por pessoa; impressão
cozinha/conta; QR na mesa para o cliente pedir; transferência/junção de
mesas; gorjeta do garçom além da taxa de serviço.
