const {FieldValue,Timestamp}=require('firebase-admin/firestore');
const {onCall,onRequest,HttpsError}=require('firebase-functions/v2/https');
const D=require('./domain.cjs'),B=require('./billing-domain.cjs'),M=require('./menu-domain.cjs');
const {timingSafeEqual}=require('node:crypto');
// Asaas escolhido: cartão 2,99%+R$0,49 (mais barato que MP 3,98% e PagBank 3,99%+0,40),
// split por walletId sem OAuth por loja. Pix fixo R$2,15 repassado por cima (gross-up).
// Credenciais SOMENTE em Secrets: ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN.
// Sem bind de Secret enquanto desligado (deploy nao exige segredo inexistente).
// Para ativar: criar ASAAS_API_KEY/ASAAS_WEBHOOK_TOKEN no Secret Manager e
// religar com defineSecret + secrets:[...] nas duas funcoes abaixo.
const asaasApiKey={value:()=>process.env.ASAAS_API_KEY||''};
const asaasWebhookToken={value:()=>process.env.ASAAS_WEBHOOK_TOKEN||''};
module.exports=({db,ref,now,need,id,op,admin,audit})=>{
  const readGateway=async()=>{const s=await ref('config','pagamentoOnline').get();return {...B.defaultGateway,...(s.exists?s.data():{})}};
  const salvarPagamentoOnline=admin(async(a,d)=>{
    const g={ativo:d.ativo===true,gateway:'asaas',pixFixoCentavos:d.pixFixoCentavos,cartaoBps:d.cartaoBps,cartaoFixoCentavos:d.cartaoFixoCentavos,repassarTaxaGateway:d.repassarTaxaGateway!==false,carteiraPlataforma:D.clean(d.carteiraPlataforma,100)};
    need(B.gatewayValid(g),'Configuração de pagamento inválida.');
    if(g.ativo)need(g.carteiraPlataforma,'Informe a carteira (walletId) da plataforma no Asaas para ativar.');
    await db.runTransaction(async tx=>{tx.set(ref('config','pagamentoOnline'),{...g,atualizadoEm:now()});audit(tx,a.uid,g.ativo?'ativar_pagamento_online':'salvar_pagamento_online','pagamentoOnline')});
    return {ok:true,ativo:g.ativo};
  });
  // Fechamento: agrupa cobranças abertas da loja no período.
  const fecharCobrancas=admin(async(a,d)=>{
    const storeId=id(d.estabelecimentoId),periodo=/^\d{4}-\d{2}$/.test(d.periodo||'')?d.periodo:B.periodKey();
    const fRef=ref('fechamentosPlataforma',storeId+'_'+periodo);
    const snap=await db.collection('cobrancasPlataforma').where('estabelecimentoId','==',storeId).where('periodo','==',periodo).where('status','==','aberta').get();
    need(snap.size>0,'Nenhuma cobrança aberta neste período.','failed-precondition');
    const total=snap.docs.reduce((s,x)=>s+Number(x.data().totalCentavos||0),0);
    await db.runTransaction(async tx=>{
      const f=await tx.get(fRef);need(!f.exists||f.data().status==='cancelado','Fechamento já existe para este período.','already-exists');
      const store=(await tx.get(ref('estabelecimentos',storeId))).data();need(store,'Loja não encontrada.','not-found');
      tx.set(fRef,{estabelecimentoId:storeId,estabelecimentoNome:store.nome,periodo,totalCentavos:total,quantidade:snap.size,status:'aguardando_pagamento',vencimentoEm:Timestamp.fromMillis(Date.now()+7*86400000),criadoEm:now(),atualizadoEm:now()});
      snap.docs.forEach(x=>tx.update(x.ref,{status:'fechada',fechamentoId:fRef.id,atualizadoEm:now()}));
      audit(tx,a.uid,'fechar_cobrancas',fRef.id);
    });
    return {ok:true,id:fRef.id,totalCentavos:total,quantidade:snap.size};
  });
  const registrarBaixaCobranca=admin(async(a,d)=>{
    const fRef=ref('fechamentosPlataforma',id(d.id)),forma=D.clean(d.formaPagamento,40)||'pix';
    return db.runTransaction(async tx=>{
      const f=(await tx.get(fRef)).data();need(f,'Fechamento não encontrado.','not-found');
      if(f.status==='pago')return {ok:true};
      need(f.status==='aguardando_pagamento','Fechamento não aguarda pagamento.','failed-precondition');
      const entries=await tx.get(db.collection('cobrancasPlataforma').where('fechamentoId','==',fRef.id));
      const others=await tx.get(db.collection('fechamentosPlataforma').where('estabelecimentoId','==',f.estabelecimentoId).where('status','==','aguardando_pagamento'));
      const draft=(await tx.get(ref('cardapios',f.estabelecimentoId))).data();
      tx.update(fRef,{status:'pago',pagoEm:now(),formaPagamento:forma,atualizadoEm:now()});
      entries.docs.forEach(x=>tx.update(x.ref,{status:'paga',atualizadoEm:now()}));
      const overdue=others.docs.some(x=>x.id!==fRef.id&&(x.data().vencimentoEm?.toMillis?.()||0)<Date.now());
      if(!overdue){tx.update(ref('estabelecimentos',f.estabelecimentoId),{pausadaCobranca:false,atualizadoEm:now()});if(draft?.slugReservado)tx.set(ref('cardapiosPublicos',draft.slugReservado),{vitrine:true},{merge:true})}
      audit(tx,a.uid,'baixa_cobranca',fRef.id);return {ok:true};
    });
  });
  const verificarAtrasos=admin(async(a)=>{
    const snap=await db.collection('fechamentosPlataforma').where('status','==','aguardando_pagamento').get();
    const overdue=snap.docs.filter(x=>(x.data().vencimentoEm?.toMillis?.()||0)<Date.now());
    const stores=[...new Set(overdue.map(x=>x.data().estabelecimentoId))];
    await db.runTransaction(async tx=>{const drafts=await Promise.all(stores.map(s=>tx.get(ref('cardapios',s))));stores.forEach((s,i)=>{tx.update(ref('estabelecimentos',s),{pausadaCobranca:true,atualizadoEm:now()});const slug=drafts[i].data()?.slugReservado;if(slug)tx.set(ref('cardapiosPublicos',slug),{vitrine:false},{merge:true})});audit(tx,a.uid,'pausar_atraso',stores.join(',')||'nenhuma')});
    return {ok:true,pausadas:stores.length};
  });
  const definirCarteiraLoja=admin(async(a,d)=>{
    const storeId=id(d.estabelecimentoId),wallet=D.clean(d.asaasWalletId,100);
    need(wallet,'Informe o walletId Asaas da loja.');
    await db.runTransaction(async tx=>{const s=await tx.get(ref('estabelecimentos',storeId));need(s.exists,'Loja não encontrada.','not-found');tx.update(ref('estabelecimentos',storeId),{asaasWalletId:wallet,atualizadoEm:now()});audit(tx,a.uid,'carteira_asaas_loja',storeId)});
    return {ok:true};
  });
  async function asaas(path,body){
    const key=asaasApiKey.value();need(key,'Pagamento online sem credencial configurada.','failed-precondition');
    const base=process.env.ASAAS_SANDBOX==='1'?'https://api-sandbox.asaas.com/v3':'https://api.asaas.com/v3';
    const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',access_token:key},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    const data=await r.json().catch(()=>({}));
    need(r.ok,'Gateway recusou a cobrança. Tente outra forma de pagamento.','failed-precondition');
    return data;
  }
  // Pagamento online do pedido: só funciona com o botão ADM ligado.
  const criarPagamentoOnline=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
    const d=request.data||{},g=await readGateway();
    need(g.ativo===true,'Pagamento online desligado. Pague direto ao restaurante.','failed-precondition');
    need(['pix_online','cartao_online'].includes(d.metodo),'Método online inválido.');
    let celular;try{celular=M.normalizeContact('telefone',d.celular)}catch(e){throw new HttpsError('invalid-argument',e.message)}
    const ip=String(request.rawRequest?.ip||'desconhecido').slice(0,100),hour=Math.floor(Date.now()/3600000);
    const rateRefs=[ref('cardapioLimites',M.hash('pagamento:'+hour+':'+ip)),ref('cardapioLimites',M.hash('pagamento:'+hour+':'+celular))];
    await db.runTransaction(async tx=>{const snaps=await tx.getAll(...rateRefs);snaps.forEach(s=>need((s.data()?.total||0)<10,'Limite de tentativas de pagamento. Tente mais tarde.','resource-exhausted'));rateRefs.forEach(r=>tx.set(r,{total:FieldValue.increment(1),expiraEm:Timestamp.fromMillis(Date.now()+86400000)},{merge:true}))});
    const pRef=ref('pedidos',id(d.pedidoId)),p=(await pRef.get()).data();
    need(p&&p.cliente?.celular===celular,'Pedido não encontrado para este celular.','not-found');
    need(!['cancelado','recusado'].includes(p.status),'Pedido cancelado.','failed-precondition');
    need(p.pagamentoOnline?.status!=='pago','Este pedido já foi pago.','failed-precondition');
    const store=(await ref('estabelecimentos',p.estabelecimentoId).get()).data();
    need(store?.ativo===true&&store?.pausadaCobranca!==true,'Restaurante indisponível.','failed-precondition');
    need(store?.asaasWalletId,'Loja ainda sem carteira de pagamento online.','failed-precondition');
    const fin=(await ref('pedidosFinanceiro',pRef.id).get()).data()||{};
    const taxaPlataforma=B.platformFeeCents(p.taxaPedidoCentavos||299,fin.taxaEntregaPlataformaCentavos||0);
    const parteLoja=p.totalCentavos-taxaPlataforma; // produtos + líquido motoboy
    const {totalCentavos,taxaGatewayCentavos}=B.grossUp(p.totalCentavos,d.metodo,g);
    const payRef=ref('pagamentosOnline',pRef.id+'_'+d.metodo);
    // Reserva atômica: cliques simultâneos não geram duas cobranças no gateway.
    const claim=await db.runTransaction(async tx=>{
      const existing=(await tx.get(payRef)).data();
      if(existing?.status==='pago')err('Este pedido já foi pago.','failed-precondition');
      if(existing?.invoiceUrl&&existing.status==='pendente')return {existing};
      if(existing?.status==='criando'&&(existing.criadoEm?.toMillis?.()||0)>Date.now()-600000)err('Pagamento em criação. Aguarde alguns segundos.','aborted');
      tx.set(payRef,{pedidoId:pRef.id,estabelecimentoId:p.estabelecimentoId,metodo:d.metodo,gateway:'asaas',totalCentavos,taxaGatewayCentavos,taxaPlataformaCentavos:taxaPlataforma,parteLojaCentavos:parteLoja,status:'criando',criadoEm:now(),atualizadoEm:now()});
      return {};
    });
    if(claim.existing)return {ok:true,invoiceUrl:claim.existing.invoiceUrl,totalCentavos:claim.existing.totalCentavos,taxaGatewayCentavos:claim.existing.taxaGatewayCentavos};
    try{
      const customer=await asaas('/customers',{name:p.cliente.nome,mobilePhone:celular,externalReference:p.clienteId||pRef.id});
      const payment=await asaas('/payments',{customer:customer.id,billingType:d.metodo==='pix_online'?'PIX':'CREDIT_CARD',value:totalCentavos/100,dueDate:new Date(Date.now()+86400000).toISOString().slice(0,10),description:'Pedido Tocou, Chegou #'+pRef.id.slice(-8),externalReference:pRef.id,split:[{walletId:store.asaasWalletId,fixedValue:parteLoja/100}]});
      let pix=null;
      if(d.metodo==='pix_online'){try{pix=await asaas('/payments/'+payment.id+'/pixQrCode',{})}catch(_){pix=null}}
      await payRef.set({pedidoId:pRef.id,estabelecimentoId:p.estabelecimentoId,metodo:d.metodo,gateway:'asaas',gatewayId:payment.id,invoiceUrl:payment.invoiceUrl||'',totalCentavos,taxaGatewayCentavos,taxaPlataformaCentavos:taxaPlataforma,parteLojaCentavos:parteLoja,status:'pendente',criadoEm:now(),atualizadoEm:now()});
      await pRef.update({pagamentoOnline:{metodo:d.metodo,status:'pendente',totalCentavos,taxaGatewayCentavos},atualizadoEm:now()});
      return {ok:true,invoiceUrl:payment.invoiceUrl||'',pixCopiaCola:pix?.payload||'',totalCentavos,taxaGatewayCentavos};
    }catch(ex){await payRef.set({status:'erro',atualizadoEm:now()},{merge:true}).catch(()=>{});throw ex}
  });
  const webhookAsaas=onRequest({region:'us-central1',invoker:'public'},async(req,res)=>{
    try{
      const token=asaasWebhookToken.value(),given=String(req.get('asaas-access-token')||'');
      if(!token||given.length!==token.length||!timingSafeEqual(Buffer.from(given),Buffer.from(token)))return res.status(401).json({erro:'nao autorizado'});
      const ev=req.body?.event,payment=req.body?.payment;
      if(!['PAYMENT_RECEIVED','PAYMENT_CONFIRMED'].includes(ev)||!D.validId(payment?.externalReference)||!payment?.id)return res.json({ok:true,ignorado:true});
      const pRef=ref('pedidos',payment.externalReference);
      await db.runTransaction(async tx=>{
        const p=(await tx.get(pRef)).data();if(!p)return;
        const pays=await tx.get(db.collection('pagamentosOnline').where('pedidoId','==',pRef.id));
        // Só confirma se o pagamento do gateway é o que nós criamos, pelo valor exato.
        const match=pays.docs.find(x=>x.data().gatewayId===payment.id&&Math.round(Number(payment.value)*100)===x.data().totalCentavos);
        if(!match)return;
        const cRef=ref('cobrancasPlataforma','pedido_'+pRef.id),c=await tx.get(cRef);
        tx.update(pRef,{pagamentoOnline:{...(p.pagamentoOnline||{}),status:'pago',pagoEm:Timestamp.now()},atualizadoEm:now()});
        pays.docs.forEach(x=>tx.update(x.ref,{status:'pago',atualizadoEm:now()}));
        if(c.exists&&c.data().status==='aberta')tx.update(cRef,{status:'paga_gateway',atualizadoEm:now()});
      });
      return res.json({ok:true});
    }catch(_){return res.status(500).json({erro:'falha'})}
  });
  const registrarTokenPush=op(['motoboy'],async(a,d)=>{
    const token=D.clean(d.token,300);need(/^ExponentPushToken\[.+\]$/.test(token)||/^ExpoPushToken\[.+\]$/.test(token),'Token de notificação inválido.');
    await ref('pushTokens',a.uid).set({motoboyId:a.entidadeId,token,atualizadoEm:now()},{merge:true});
    return {ok:true};
  });
  return {salvarPagamentoOnline,fecharCobrancas,registrarBaixaCobranca,verificarAtrasos,definirCarteiraLoja,criarPagamentoOnline,webhookAsaas,registrarTokenPush,readGateway};
};
