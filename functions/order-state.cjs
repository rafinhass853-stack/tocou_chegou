// Máquina de estados canônica do pedido (Fase 4).
// Estados gravados hoje são preservados; o estado canônico do brief é
// derivado de status + pagamentoOnline.status, sem migração de dados.
const ORDER_TRANSITIONS={
  novo:['aceito','recusado','cancelado'],
  aceito:['preparando','cancelado'],
  preparando:['pronto','cancelado'],
  pronto:['saiu_para_entrega','entregue'],
  saiu_para_entrega:['entregue'],
  entregue:[],recusado:[],cancelado:[]
};
const TERMINAL=['entregue','recusado','cancelado'];
// Quem pode executar cada transição manual (atualizarPedido).
const TRANSITION_ROLES={
  aceito:['estabelecimento','adm'],recusado:['estabelecimento','adm'],
  cancelado:['estabelecimento','adm'],preparando:['estabelecimento','adm'],
  pronto:['estabelecimento','adm'],saiu_para_entrega:['estabelecimento','adm','motoboy'],
  entregue:['estabelecimento','adm','motoboy']
};
function canTransition(from,to,role){
  if(from===to)return true;
  if(!(ORDER_TRANSITIONS[from]||[]).includes(to))return false;
  if(role&&!(TRANSITION_ROLES[to]||[]).includes(role))return false;
  return true;
}
// Estado canônico (brief seção 8) derivado, sem gravar nada novo.
function canonicalState(order={}){
  const pay=order.pagamentoOnline?.status;
  if(order.status==='cancelado'||order.status==='recusado')return pay==='pago'?'reembolso_solicitado':'cancelado';
  if(pay==='estornado')return 'reembolsado';
  if(pay==='contestado')return 'em_contestacao';
  if(order.status==='novo'&&pay&&pay!=='pago')return pay==='em_analise'?'pagamento_em_analise':'aguardando_pagamento';
  if(order.status==='novo')return pay==='pago'?'aguardando_estabelecimento':'aguardando_pagamento';
  return {aceito:'pedido_aceito',preparando:'em_preparacao',pronto:'pronto_para_retirada',
    saiu_para_entrega:'em_entrega',entregue:'entregue'}[order.status]||order.status||'desconhecido';
}
const LABELS={aguardando_pagamento:'Aguardando pagamento',pagamento_em_analise:'Pagamento em análise',
  pagamento_aprovado:'Pagamento aprovado',aguardando_estabelecimento:'Aguardando estabelecimento',
  pedido_aceito:'Pedido aceito',em_preparacao:'Em preparação',pronto_para_retirada:'Pronto para retirada',
  aguardando_entregador:'Aguardando entregador',entregador_atribuido:'Entregador atribuído',
  pedido_retirado:'Pedido retirado',em_entrega:'Em entrega',entregue:'Entregue',cancelado:'Cancelado',
  reembolso_solicitado:'Reembolso solicitado',reembolsado:'Reembolsado',em_contestacao:'Em contestação'};
module.exports={ORDER_TRANSITIONS,TRANSITION_ROLES,TERMINAL,canTransition,canonicalState,LABELS};
