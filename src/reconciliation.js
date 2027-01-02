// Conciliação financeira (Fase 3) — domínio puro, somente leitura.
// Classifica divergências a partir dos registros JÁ existentes
// (pedidos, pagamentosOnline, cobrancasPlataforma, repassesMotoboy,
// webhookEventos). Nunca modifica registro, nunca inventa valor e nunca
// marca nada como pago/estornado: só aponta para conferência humana.
// Limite conhecido: opera sobre a janela carregada pelo painel; registro
// fora da janela pode gerar "sem correspondente" — o detalhe diz isso.
export const reconciliationCategories={
  pedido_sem_pagamento:'Pedido sem pagamento confirmado',
  pagamento_duplicado:'Pagamento duplicado',
  divergencia_valor:'Divergência de valor',
  cancelamento_sem_confirmacao:'Cancelamento sem confirmação financeira',
  reembolso_pendente:'Reembolso pendente',
  contestacao:'Contestação / chargeback',
  pendente:'Pendente há muito tempo',
  falha_provedor:'Falha do provedor',
  inconsistencia:'Inconsistência de registro',
};
const ONLINE=['pix_online','debito_online','cartao_online'];
const ACEITO=['aceito','preparando','pronto','saiu_para_entrega','entregue'];
const ms=v=>{
  if(v==null)return null;
  if(typeof v==='number')return Number.isFinite(v)?v:null;
  if(typeof v?.toMillis==='function')return v.toMillis();
  const t=Date.parse(v);return Number.isFinite(t)?t:null;
};
const cents=v=>Number.isSafeInteger(v)?v:null;
export function reconcileFinance({pedidos=[],pagamentos=[],cobrancas=[],repasses=[],webhooks=[]}={},opts={}){
  const now=opts.now??Date.now();
  const pendenteMs=opts.pendenteMs??24*3600000;      // pagamento pendente >24h
  const repasseMs=opts.repasseMs??24*3600000;        // repasse pendente >24h
  const itens=[];
  const add=(categoria,severidade,referencia,detalhe,extra={})=>itens.push({
    categoria,severidade,referencia:String(referencia||''),
    estabelecimentoId:extra.estabelecimentoId||'',valorCentavos:cents(extra.valorCentavos),
    detalhe,criadoEmMs:ms(extra.criadoEm)});
  const pedidoPorId=new Map(pedidos.map(p=>[String(p.id),p]));
  const paysPorPedido=new Map();
  for(const pay of pagamentos){
    const k=String(pay.pedidoId||'');
    if(!paysPorPedido.has(k))paysPorPedido.set(k,[]);
    paysPorPedido.get(k).push(pay);
  }
  const cobrancaPorPedido=new Map(cobrancas.filter(c=>c.pedidoId).map(c=>[String(c.pedidoId),c]));

  // --- Pedidos x pagamentos ---
  for(const p of pedidos){
    const pays=paysPorPedido.get(String(p.id))||[];
    const pagos=pays.filter(x=>x.status==='pago');
    const online=ONLINE.includes(p.formaPagamento);
    const ref='pedido #'+String(p.id).slice(-8);
    const base={estabelecimentoId:p.estabelecimentoId,valorCentavos:p.totalCentavos,criadoEm:p.criadoEm};
    if(online&&ACEITO.includes(p.status)&&!pagos.length&&p.pagamentoOnline?.status!=='pago')
      add('pedido_sem_pagamento','critica',ref,'Pedido em "'+p.status+'" sem pagamento online confirmado (aceite exige pago).',base);
    if(p.pagamentoOnline?.status==='pago'&&!pagos.length)
      add('inconsistencia','critica',ref,'Pedido marcado pago, mas nenhum pagamentoOnline pago na janela carregada.',base);
    if(pagos.length&&p.pagamentoOnline?.status!=='pago'&&!['cancelado','recusado'].includes(p.status))
      add('inconsistencia','alta',ref,'Pagamento confirmado existe, mas o pedido não está marcado pago.',base);
    if(['cancelado','recusado'].includes(p.status)&&pagos.length)
      add('cancelamento_sem_confirmacao','critica',ref,'Pedido '+p.status+' com pagamento confirmado: reembolso ao cliente não tem confirmação registrada.',{...base,valorCentavos:pagos.reduce((s,x)=>s+(cents(x.totalCentavos)||0),0)});
    if(['cancelado','recusado'].includes(p.status)&&pays.some(x=>['pendente','criando'].includes(x.status)))
      add('cancelamento_sem_confirmacao','alta',ref,'Pedido '+p.status+' ainda com cobrança online pendente (cancelamento no provedor não confirmado).',base);
    const cob=cobrancaPorPedido.get(String(p.id));
    if(ACEITO.includes(p.status)&&pagos.length&&!cob)
      add('inconsistencia','alta',ref,'Pedido aceito e pago sem cobrança da plataforma na janela carregada.',base);
    if(cob&&pagos.length&&cob.status==='aberta')
      add('divergencia_valor','alta',ref,'Pagamento confirmado, mas a cobrança da plataforma continua aberta (esperado paga_gateway).',{...base,valorCentavos:cob.totalCentavos});
    if(cob&&pagos.length&&cents(cob.totalCentavos)!=null&&cents(pagos[0].taxaPlataformaCentavos)!=null&&cob.totalCentavos!==pagos[0].taxaPlataformaCentavos)
      add('divergencia_valor','alta',ref,'Cobrança da plataforma ('+cob.totalCentavos+' centavos) difere da taxa no split do pagamento ('+pagos[0].taxaPlataformaCentavos+' centavos).',{...base,valorCentavos:cob.totalCentavos-pagos[0].taxaPlataformaCentavos});
  }

  // --- Pagamentos ---
  const pagosPorGateway=new Map();
  for(const pay of pagamentos){
    const ref='pagamento #'+String(pay.pedidoId||pay.id||'').slice(-8);
    const base={estabelecimentoId:pay.estabelecimentoId,valorCentavos:pay.totalCentavos,criadoEm:pay.criadoEm};
    const pedido=pedidoPorId.get(String(pay.pedidoId||''));
    if(pay.pedidoId&&!pedido)
      add('inconsistencia','media',ref,'Pagamento sem pedido correspondente na janela carregada (pode ser janela, conferir antes de concluir).',base);
    const partes=['parteLojaCentavos','taxaPlataformaCentavos','taxaGatewayCentavos'].map(k=>cents(pay[k]));
    if(cents(pay.totalCentavos)==null||partes.some(v=>v==null)||pay.totalCentavos<=0)
      add('inconsistencia','alta',ref,'Valores do pagamento ausentes, não inteiros ou não positivos.',base);
    else if(partes[0]+partes[1]+partes[2]!==pay.totalCentavos)
      add('divergencia_valor','critica',ref,'Parte loja + taxa plataforma + taxa gateway não fecha com o total cobrado.',{...base,valorCentavos:pay.totalCentavos-(partes[0]+partes[1]+partes[2])});
    if(pay.status==='pago'){
      if(!pay.gatewayId)add('inconsistencia','alta',ref,'Pagamento pago sem identificador do provedor (gatewayId).',base);
      if(!ms(pay.pagoEm))add('inconsistencia','media',ref,'Pagamento pago sem data de confirmação (pagoEm).',base);
      const g=String(pay.gateway||'')+':'+String(pay.gatewayId||'');
      if(pay.gatewayId){if(!pagosPorGateway.has(g))pagosPorGateway.set(g,[]);pagosPorGateway.get(g).push(pay);}
    }
    if(pay.gateway&&pay.gateway!=='mercadopago'&&['pendente','criando'].includes(pay.status))
      add('inconsistencia','alta',ref,'Cobrança legada ('+pay.gateway+') ainda aberta; provedor único é Mercado Pago — conferir se ainda pode confirmar.',base);
    if(['pendente','criando'].includes(pay.status)){
      const criado=ms(pay.criadoEm),expira=ms(pay.expiraEm);
      if((expira&&expira<now)||(criado&&now-criado>pendenteMs))
        add('pendente','media',ref,'Cobrança online pendente além do prazo (expirada ou >24h) sem confirmação nem expiração registrada.',base);
    }
    if(pay.status==='erro')
      add('falha_provedor','alta',ref,'Criação da cobrança falhou no provedor.',base);
    // Status de provedor gravados em campos futuros/legados: só classifica
    // o que estiver registrado; ausência não vira "sem reembolso".
    const prov=String(pay.gatewayStatus||pay.statusProvedor||'');
    if(['refunded','refund_pending','estornado','reembolso_pendente'].includes(prov)||pay.status==='estornado')
      add('reembolso_pendente','alta',ref,'Reembolso registrado como '+ (prov||pay.status) +' sem confirmação final.',base);
    if(['charged_back','in_mediation','chargeback','contestacao'].includes(prov)||pay.status==='contestado')
      add('contestacao','critica',ref,'Contestação/chargeback registrado como '+(prov||pay.status)+'; valor pode ser debitado da loja.',base);
  }
  for(const [pedidoId,pays] of paysPorPedido){
    const pagos=pays.filter(x=>x.status==='pago');
    if(pedidoId&&pagos.length>1)
      add('pagamento_duplicado','critica','pedido #'+pedidoId.slice(-8),pagos.length+' pagamentos confirmados para o mesmo pedido.',{estabelecimentoId:pagos[0].estabelecimentoId,valorCentavos:pagos.reduce((s,x)=>s+(cents(x.totalCentavos)||0),0),criadoEm:pagos[0].criadoEm});
  }
  for(const [,pays] of pagosPorGateway){
    if(pays.length>1)
      add('pagamento_duplicado','critica','pagamento #'+String(pays[0].pedidoId||'').slice(-8),'Mesmo identificador do provedor confirmado em '+pays.length+' registros.',{estabelecimentoId:pays[0].estabelecimentoId,valorCentavos:pays[0].totalCentavos,criadoEm:pays[0].criadoEm});
  }

  // --- Cobranças da plataforma ---
  for(const c of cobrancas){
    const ref='cobrança #'+String(c.pedidoId||c.entregaId||c.id||'').slice(-8);
    const base={estabelecimentoId:c.estabelecimentoId,valorCentavos:c.totalCentavos,criadoEm:c.criadoEm};
    const soma=(cents(c.taxaPedidoCentavos)||0)+(cents(c.taxaEntregaPlataformaCentavos)||0);
    if(cents(c.totalCentavos)==null||c.totalCentavos!==soma)
      add('divergencia_valor','alta',ref,'Total da cobrança difere de taxa do pedido + taxa fixa da entrega.',{...base,valorCentavos:cents(c.totalCentavos)==null?null:c.totalCentavos-soma});
    if(c.status==='paga_gateway'&&c.pedidoId){
      const pagos=(paysPorPedido.get(String(c.pedidoId))||[]).filter(x=>x.status==='pago');
      if(!pagos.length)add('inconsistencia','critica',ref,'Cobrança baixada como paga_gateway sem pagamento confirmado na janela carregada.',base);
    }
    if(!c.pedidoId&&!c.entregaId)
      add('inconsistencia','media',ref,'Cobrança sem pedido nem entrega de origem.',base);
  }

  // --- Repasses ao motoboy (nunca pagos sem confirmação) ---
  for(const r of repasses){
    const ref='repasse #'+String(r.entregaId||r.id||'').slice(-8);
    const base={estabelecimentoId:r.estabelecimentoId,valorCentavos:r.valorCentavos,criadoEm:r.criadoEm};
    if(cents(r.valorCentavos)==null||r.valorCentavos<=0)
      add('inconsistencia','alta',ref,'Repasse com valor ausente ou não positivo.',base);
    if(r.status==='enviado')
      add('pendente','alta',ref,'Repasse enviado ao provedor, ainda sem confirmação final — não é pago.',base);
    if(['pendente','processando'].includes(r.status)){
      const criado=ms(r.criadoEm);
      if(criado&&now-criado>repasseMs)
        add('pendente','media',ref,'Repasse '+r.status+' há mais de 24h'+(r.motivo?' ('+r.motivo+')':'')+'.',base);
    }
    if(r.motivo==='falha_payout_mp')
      add('falha_provedor','alta',ref,'Última tentativa de Payouts falhou no Mercado Pago; repasse segue pendente.',base);
    if(r.status==='pago'&&!r.gatewayId)
      add('inconsistencia','critica',ref,'Repasse marcado pago sem identificador/confirmação do provedor.',base);
  }

  // --- Webhooks ---
  for(const h of webhooks){
    if(h.resultado&&!['confirmado','vinculado'].includes(h.resultado))
      add('falha_provedor','media','webhook '+(h.gateway||'')+' '+(h.tipo||''),'Evento recebido com resultado "'+h.resultado+'" (não confirmou nada).',{estabelecimentoId:h.estabelecimentoId,criadoEm:h.criadoEm});
  }

  const ordem={critica:0,alta:1,media:2};
  itens.sort((a,b)=>(ordem[a.severidade]-ordem[b.severidade])||((a.criadoEmMs||0)-(b.criadoEmMs||0)));
  const porCategoria={};
  for(const i of itens)porCategoria[i.categoria]=(porCategoria[i.categoria]||0)+1;
  return {itens,resumo:{total:itens.length,criticas:itens.filter(i=>i.severidade==='critica').length,porCategoria}};
}
