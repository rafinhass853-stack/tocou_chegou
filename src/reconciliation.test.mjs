import assert from 'node:assert/strict';
import {reconcileFinance} from './reconciliation.js';
const NOW=Date.parse('2027-01-02T12:00:00-03:00');
const h=n=>NOW-n*3600000;
const cats=r=>r.itens.map(i=>i.categoria);

// Cenário limpo: pedido aceito, pago, split fecha, cobrança paga_gateway.
const limpo=reconcileFinance({
  pedidos:[{id:'ped1',estabelecimentoId:'loja1',status:'entregue',formaPagamento:'pix_online',totalCentavos:5000,taxaPedidoCentavos:299,pagamentoOnline:{status:'pago'},criadoEm:h(2)}],
  pagamentos:[{id:'ped1_pix_online',pedidoId:'ped1',estabelecimentoId:'loja1',gateway:'mercadopago',gatewayId:'ord1',status:'pago',totalCentavos:5100,parteLojaCentavos:4701,taxaPlataformaCentavos:399,taxaGatewayCentavos:0,pagoEm:h(1),criadoEm:h(2)}],
  cobrancas:[{id:'pedido_ped1',pedidoId:'ped1',estabelecimentoId:'loja1',taxaPedidoCentavos:299,taxaEntregaPlataformaCentavos:100,totalCentavos:399,status:'paga_gateway',criadoEm:h(2)}],
  repasses:[{id:'ent1',entregaId:'ent1',estabelecimentoId:'loja1',valorCentavos:800,status:'pendente',motivo:'aguardando_liberacao_payouts_mp',criadoEm:h(1)}],
  webhooks:[{gateway:'mercadopago',tipo:'order',resultado:'confirmado',criadoEm:h(1)}],
},{now:NOW});
assert.equal(limpo.resumo.total,0,JSON.stringify(limpo.itens));

// Divergências de cada categoria pedida no brief.
const r=reconcileFinance({
  pedidos:[
    {id:'sempgto1',estabelecimentoId:'loja1',status:'preparando',formaPagamento:'pix_online',totalCentavos:3000,pagamentoOnline:{status:'pendente'},criadoEm:h(3)},
    {id:'cancel1',estabelecimentoId:'loja1',status:'cancelado',formaPagamento:'cartao_online',totalCentavos:4000,pagamentoOnline:{status:'pago'},criadoEm:h(5)},
    {id:'duplic1',estabelecimentoId:'loja1',status:'entregue',formaPagamento:'pix_online',totalCentavos:2000,pagamentoOnline:{status:'pago'},criadoEm:h(6)},
  ],
  pagamentos:[
    {id:'a',pedidoId:'cancel1',estabelecimentoId:'loja1',gateway:'mercadopago',gatewayId:'ord-c',status:'pago',totalCentavos:4100,parteLojaCentavos:3701,taxaPlataformaCentavos:399,taxaGatewayCentavos:0,pagoEm:h(4),criadoEm:h(5)},
    {id:'b',pedidoId:'duplic1',estabelecimentoId:'loja1',gateway:'mercadopago',gatewayId:'ord-d1',status:'pago',totalCentavos:2100,parteLojaCentavos:1701,taxaPlataformaCentavos:399,taxaGatewayCentavos:0,pagoEm:h(5),criadoEm:h(6)},
    {id:'c',pedidoId:'duplic1',estabelecimentoId:'loja1',gateway:'mercadopago',gatewayId:'ord-d2',status:'pago',totalCentavos:2100,parteLojaCentavos:1701,taxaPlataformaCentavos:399,taxaGatewayCentavos:0,pagoEm:h(5),criadoEm:h(6)},
    {id:'d',pedidoId:'orfao123',estabelecimentoId:'loja1',gateway:'mercadopago',gatewayId:'ord-o',status:'erro',totalCentavos:1000,parteLojaCentavos:600,taxaPlataformaCentavos:399,taxaGatewayCentavos:0,criadoEm:h(30)},
    {id:'e',pedidoId:'sempgto1',estabelecimentoId:'loja1',gateway:'mercadopago',gatewayId:'ord-s',status:'pendente',totalCentavos:3100,parteLojaCentavos:2701,taxaPlataformaCentavos:399,taxaGatewayCentavos:0,expiraEm:h(1),criadoEm:h(30)},
    {id:'f',pedidoId:'cancel1',estabelecimentoId:'loja1',gateway:'mercadopago',gatewayId:'ord-r',status:'pago',gatewayStatus:'refunded',totalCentavos:100,parteLojaCentavos:100,taxaPlataformaCentavos:0,taxaGatewayCentavos:0,pagoEm:h(4),criadoEm:h(5)},
    {id:'g',pedidoId:'duplic1',estabelecimentoId:'loja1',gateway:'mercadopago',gatewayId:'ord-x',status:'pago',gatewayStatus:'charged_back',totalCentavos:50,parteLojaCentavos:50,taxaPlataformaCentavos:0,taxaGatewayCentavos:0,pagoEm:h(5),criadoEm:h(6)},
  ],
  cobrancas:[
    {id:'pedido_duplic1',pedidoId:'duplic1',estabelecimentoId:'loja1',taxaPedidoCentavos:299,taxaEntregaPlataformaCentavos:100,totalCentavos:999,status:'aberta',criadoEm:h(6)},
    {id:'pedido_sumido',pedidoId:'sumido12',estabelecimentoId:'loja1',taxaPedidoCentavos:299,taxaEntregaPlataformaCentavos:0,totalCentavos:299,status:'paga_gateway',criadoEm:h(6)},
  ],
  repasses:[
    {id:'ent9',entregaId:'ent9',estabelecimentoId:'loja1',valorCentavos:900,status:'pendente',motivo:'falha_payout_mp',criadoEm:h(72)},
    {id:'ent10',entregaId:'ent10',estabelecimentoId:'loja1',valorCentavos:700,status:'enviado',gatewayId:'pay1',criadoEm:h(2)},
    {id:'ent11',entregaId:'ent11',estabelecimentoId:'loja1',valorCentavos:700,status:'pago',criadoEm:h(2)},
  ],
  webhooks:[{gateway:'mercadopago',tipo:'order',resultado:'ignorado',criadoEm:h(1)}],
},{now:NOW});
const c=cats(r);
for(const esperado of ['pedido_sem_pagamento','pagamento_duplicado','divergencia_valor','cancelamento_sem_confirmacao','reembolso_pendente','contestacao','pendente','falha_provedor','inconsistencia'])
  assert.ok(c.includes(esperado),'faltou categoria '+esperado+': '+c.join(','));
assert.ok(r.resumo.criticas>=3);
assert.equal(r.itens[0].severidade,'critica');
// Somente leitura: entrada não é modificada.
const entrada={pedidos:[{id:'p1',status:'aceito',formaPagamento:'pix_online',totalCentavos:100,criadoEm:h(1)}],pagamentos:[],cobrancas:[],repasses:[],webhooks:[]};
const antes=JSON.stringify(entrada);reconcileFinance(entrada,{now:NOW});
assert.equal(JSON.stringify(entrada),antes);
// Timestamp Firestore-like e janela vazia não quebram.
assert.equal(reconcileFinance({},{now:NOW}).resumo.total,0);
assert.equal(reconcileFinance({pedidos:[{id:'p2',status:'novo',formaPagamento:'pix_online',totalCentavos:100,criadoEm:{toMillis:()=>h(1)}}]},{now:NOW}).resumo.total,0);
console.log('reconciliation ok');
