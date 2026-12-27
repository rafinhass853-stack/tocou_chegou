const {FieldValue,Timestamp}=require('firebase-admin/firestore');
const {onCall,onRequest,HttpsError}=require('firebase-functions/v2/https');
const D=require('./domain.cjs'),B=require('./billing-domain.cjs'),M=require('./menu-domain.cjs');
const {timingSafeEqual,createHmac,randomBytes,createHash}=require('node:crypto');
// Mercado Pago (escolhido por Rafael): OAuth por loja, API de Orders
// (Checkout Pro; Preferences descontinuada) com marketplace_fee =
// taxa plataforma + taxa gateway repassada (gross-up). Webhook: evento
// Order configurado no painel MP apontando para webhookMercadoPago.
// Pix/débito/crédito, sem dinheiro/boleto. Asaas mantido como opção.
// Credenciais SOMENTE em Secrets/env: MP_ACCESS_TOKEN (plataforma),
// MP_CLIENT_ID, MP_CLIENT_SECRET, MP_WEBHOOK_SECRET, MP_REDIRECT_URI.
// Token OAuth da loja fica em coleção privada sem leitura cliente (regras).
// Desligado por padrão: botão ADM em Configurações. Para ativar: criar app MP,
// secrets acima, loja conectar via iniciarConexaoMercadoPago, ligar o botão.
const envSecret=n=>({value:()=>process.env[n]||''});
const asaasApiKey=envSecret('ASAAS_API_KEY'),asaasWebhookToken=envSecret('ASAAS_WEBHOOK_TOKEN');
const mpAccessToken=envSecret('MP_ACCESS_TOKEN'),mpClientId=envSecret('MP_CLIENT_ID'),mpClientSecret=envSecret('MP_CLIENT_SECRET'),mpWebhookSecret=envSecret('MP_WEBHOOK_SECRET');
module.exports=({db,ref,now,need,id,op,admin,audit})=>{
  // Registro de webhook p/ painel ADM (sem segredo nem payload bruto).
  const logWebhook=async(gateway,tipo,gatewayId,pedidoId,resultado,estabelecimentoId)=>{try{await db.collection('webhookEventos').add({gateway,tipo:String(tipo||'').slice(0,60),gatewayId:String(gatewayId||'').slice(0,120),pedidoId:pedidoId||'',estabelecimentoId:estabelecimentoId||'',resultado,criadoEm:now()})}catch(_){}};
  const readGateway=async()=>{const s=await ref('config','pagamentoOnline').get();return {...B.defaultGateway,...(s.exists?s.data():{})}};
  const salvarPagamentoOnline=admin(async(a,d)=>{
    const g={ativo:d.ativo===true,gateway:d.gateway==='asaas'?'asaas':'mercadopago',pixBps:d.pixBps??99,debitoBps:d.debitoBps??199,pixFixoCentavos:d.pixFixoCentavos??215,cartaoBps:d.cartaoBps??398,cartaoFixoCentavos:d.cartaoFixoCentavos??0,repassarTaxaGateway:d.repassarTaxaGateway!==false,carteiraPlataforma:D.clean(d.carteiraPlataforma,100)};
    need(B.gatewayValid(g),'Configuração de pagamento inválida.');
    if(g.ativo&&g.gateway==='asaas')need(g.carteiraPlataforma,'Informe a carteira (walletId) da plataforma no Asaas para ativar.');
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
    need(['pix_online','debito_online','cartao_online'].includes(d.metodo),'Método online inválido.');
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
    if(g.gateway==='asaas')need(store?.asaasWalletId,'Loja ainda sem carteira de pagamento online.','failed-precondition');else need(store?.mpConectado===true,'Loja ainda não conectou o Mercado Pago.','failed-precondition');
    const fin=(await ref('pedidosFinanceiro',pRef.id).get()).data()||{};
    const taxaPlataforma=B.platformFeeCents(p.taxaPedidoCentavos||299,fin.taxaEntregaPlataformaCentavos||0);
    const parteLoja=p.totalCentavos-taxaPlataforma; // produtos + líquido motoboy
    const {totalCentavos,taxaGatewayCentavos}=B.grossUp(p.totalCentavos,d.metodo,g);
    const payRef=ref('pagamentosOnline',pRef.id+'_'+d.metodo);
    // Reserva atômica: cliques simultâneos não geram duas cobranças no gateway.
    const claim=await db.runTransaction(async tx=>{
      const existing=(await tx.get(payRef)).data();
      if(existing?.status==='pago')need(false,'Este pedido já foi pago.','failed-precondition');
      if(existing?.invoiceUrl&&existing.status==='pendente')return {existing};
      if(existing?.status==='criando'&&(existing.criadoEm?.toMillis?.()||0)>Date.now()-600000)need(false,'Pagamento em criação. Aguarde alguns segundos.','aborted');
      tx.set(payRef,{pedidoId:pRef.id,estabelecimentoId:p.estabelecimentoId,estabelecimentoNome:store.nome||'',metodo:d.metodo,gateway:g.gateway,totalCentavos,taxaGatewayCentavos,taxaPlataformaCentavos:taxaPlataforma,parteLojaCentavos:parteLoja,status:'criando',criadoEm:now(),atualizadoEm:now()});
      return {};
    });
    if(claim.existing)return {ok:true,invoiceUrl:claim.existing.invoiceUrl,totalCentavos:claim.existing.totalCentavos,taxaGatewayCentavos:claim.existing.taxaGatewayCentavos};
    try{
      if(g.gateway==='mercadopago'){
        const cred=(await ref('pagamentosCredenciaisLoja',p.estabelecimentoId).get()).data();
        need(cred?.mpAccessToken,'Loja ainda não conectou o Mercado Pago.','failed-precondition');
        const email=D.emailValid(D.clean(d.email,254).toLowerCase())?D.clean(d.email,254).toLowerCase():'cliente'+celular+'@tocouchegou.com';
        const order=await mp('/v1/orders',B.mpOrderBody({pedidoId:pRef.id,totalCentavos,marketplaceFeeCentavos:taxaPlataforma+taxaGatewayCentavos,metodo:d.metodo,email}),cred.mpAccessToken,payRef.id);
        need(order.id&&order.checkout_url,'Mercado Pago não gerou o checkout.','failed-precondition');
        await payRef.set({pedidoId:pRef.id,estabelecimentoId:p.estabelecimentoId,estabelecimentoNome:store.nome||'',metodo:d.metodo,gateway:'mercadopago',api:'orders',gatewayId:String(order.id),invoiceUrl:order.checkout_url,totalCentavos,taxaGatewayCentavos,taxaPlataformaCentavos:taxaPlataforma,parteLojaCentavos:parteLoja,status:'pendente',criadoEm:now(),atualizadoEm:now()});
        await pRef.update({pagamentoOnline:{metodo:d.metodo,status:'pendente',totalCentavos,taxaGatewayCentavos},atualizadoEm:now()});
        return {ok:true,invoiceUrl:order.checkout_url,totalCentavos,taxaGatewayCentavos};
      }
      const customer=await asaas('/customers',{name:p.cliente.nome,mobilePhone:celular,externalReference:p.clienteId||pRef.id});
      const payment=await asaas('/payments',{customer:customer.id,billingType:d.metodo==='pix_online'?'PIX':'CREDIT_CARD',value:totalCentavos/100,dueDate:new Date(Date.now()+86400000).toISOString().slice(0,10),description:'Pedido Tocou, Chegou #'+pRef.id.slice(-8),externalReference:pRef.id,split:[{walletId:store.asaasWalletId,fixedValue:parteLoja/100}]});
      let pix=null;
      if(d.metodo==='pix_online'){try{pix=await asaas('/payments/'+payment.id+'/pixQrCode',{})}catch(_){pix=null}}
      await payRef.set({pedidoId:pRef.id,estabelecimentoId:p.estabelecimentoId,estabelecimentoNome:store.nome||'',metodo:d.metodo,gateway:'asaas',gatewayId:payment.id,invoiceUrl:payment.invoiceUrl||'',totalCentavos,taxaGatewayCentavos,taxaPlataformaCentavos:taxaPlataforma,parteLojaCentavos:parteLoja,status:'pendente',criadoEm:now(),atualizadoEm:now()});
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
      const pRef=ref('pedidos',payment.externalReference);let confirmado=null;
      await db.runTransaction(async tx=>{
        const p=(await tx.get(pRef)).data();if(!p)return;
        const pays=await tx.get(db.collection('pagamentosOnline').where('pedidoId','==',pRef.id));
        // Só confirma se o pagamento do gateway é o que nós criamos, pelo valor exato.
        const match=pays.docs.find(x=>x.data().gatewayId===payment.id&&Math.round(Number(payment.value)*100)===x.data().totalCentavos);
        if(!match)return;
        const cRef=ref('cobrancasPlataforma','pedido_'+pRef.id),c=await tx.get(cRef);
        tx.update(pRef,{pagamentoOnline:{...(p.pagamentoOnline||{}),status:'pago',pagoEm:Timestamp.now()},atualizadoEm:now()});
        pays.docs.forEach(x=>tx.update(x.ref,x.id===match.id?{status:'pago',pagoEm:Timestamp.now(),webhookStatus:'confirmado',webhookEm:Timestamp.now(),atualizadoEm:now()}:{status:x.data().status==='pago'?'pago':'expirado',atualizadoEm:now()}));
        if(c.exists&&c.data().status==='aberta')tx.update(cRef,{status:'paga_gateway',atualizadoEm:now()});
        confirmado={estabelecimentoId:p.estabelecimentoId};
      });
      if(confirmado)await logWebhook('asaas',ev,payment.id,payment.externalReference,'confirmado',confirmado.estabelecimentoId);
      return res.json({ok:true});
    }catch(_){return res.status(500).json({erro:'falha'})}
  });

  async function mp(path,body,token,idempotencyKey){
    const key=token||mpAccessToken.value();need(key,'Pagamento online sem credencial Mercado Pago configurada.','failed-precondition');
    const r=await fetch('https://api.mercadopago.com'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,...(idempotencyKey?{'X-Idempotency-Key':idempotencyKey}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
    const data=await r.json().catch(()=>({}));
    need(r.ok,'Mercado Pago recusou a operação.','failed-precondition');
    return data;
  }
  const mpRedirectUri=()=>process.env.MP_REDIRECT_URI||'https://us-central1-tocouchegou.cloudfunctions.net/callbackMercadoPago';
  // OAuth da loja: ADM ou a própria loja gera link; state aleatório hasheado, 15 min.
  const iniciarConexaoMercadoPago=op(['adm','estabelecimento'],async(a,d)=>{
    const storeId=a.papel==='estabelecimento'?a.entidadeId:id(d.estabelecimentoId);
    need(mpClientId.value(),'Configure MP_CLIENT_ID nos Secrets antes de conectar lojas.','failed-precondition');
    const state=randomBytes(32).toString('base64url');
    await ref('mpOAuthStates',createHash('sha256').update(state).digest('hex')).set({estabelecimentoId:storeId,uid:a.uid,expiraEm:Timestamp.fromMillis(Date.now()+900000),criadoEm:now()});
    const url='https://auth.mercadolivre.com.br/authorization?response_type=code&client_id='+encodeURIComponent(mpClientId.value())+'&redirect_uri='+encodeURIComponent(mpRedirectUri())+'&state='+encodeURIComponent(state);
    return {ok:true,url};
  });
  const callbackMercadoPago=onRequest({region:'us-central1',invoker:'public'},async(req,res)=>{
    try{
      const code=String(req.query.code||''),state=String(req.query.state||'');
      if(!code||!state)return res.status(400).send('Link inválido.');
      const sRef=ref('mpOAuthStates',createHash('sha256').update(state).digest('hex')),s=(await sRef.get()).data();
      if(!s||(s.expiraEm?.toMillis?.()||0)<Date.now())return res.status(400).send('Link expirado. Gere outro no painel.');
      const r=await fetch('https://api.mercadolibre.com/oauth/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({grant_type:'authorization_code',client_id:mpClientId.value(),client_secret:mpClientSecret.value(),code,redirect_uri:mpRedirectUri()}),signal:AbortSignal.timeout(15000)});
      const tok=await r.json().catch(()=>({}));
      if(!r.ok||!tok.access_token)return res.status(400).send('Mercado Pago não autorizou. Tente novamente.');
      await db.runTransaction(async tx=>{
        tx.set(ref('pagamentosCredenciaisLoja',s.estabelecimentoId),{mpAccessToken:tok.access_token,mpRefreshToken:tok.refresh_token||'',mpUserId:String(tok.user_id||''),atualizadoEm:now()},{merge:true});
        tx.update(ref('estabelecimentos',s.estabelecimentoId),{mpConectado:true,mpUserId:String(tok.user_id||''),atualizadoEm:now()});
        tx.delete(sRef);audit(tx,s.uid,'conectar_mercado_pago',s.estabelecimentoId);
      });
      return res.send('Mercado Pago conectado! Pode fechar esta página e voltar ao Tocou, Chegou.');
    }catch(_){return res.status(500).send('Falha ao conectar. Tente novamente.')}
  });
  const webhookMercadoPago=onRequest({region:'us-central1',invoker:'public'},async(req,res)=>{
    try{
      const secret=mpWebhookSecret.value(),sig=String(req.get('x-signature')||''),reqId=String(req.get('x-request-id')||'');
      const dataId=String(req.body?.data?.id||req.query['data.id']||'');
      if(secret){const parts=Object.fromEntries(sig.split(',').map(x=>x.trim().split('=')));const manifest='id:'+dataId+';request-id:'+reqId+';ts:'+(parts.ts||'')+';';const expected=createHmac('sha256',secret).update(manifest).digest('hex');if(!parts.v1||parts.v1.length!==expected.length||!timingSafeEqual(Buffer.from(parts.v1),Buffer.from(expected)))return res.status(401).json({erro:'nao autorizado'})}
      const tipo=String(req.body?.type||''),acao=String(req.body?.action||'');
      if(!dataId||!(tipo==='order'||acao.startsWith('order')||tipo==='payment'||acao.startsWith('payment')))return res.json({ok:true,ignorado:true});
      let pedidoId,totalEsperado=null;
      if(tipo==='order'||acao.startsWith('order')){
        // Orders: data.id é a order; busca com token da loja dona do pagamento.
        const paysSnap=await db.collection('pagamentosOnline').where('gatewayId','==',dataId).limit(1).get();
        if(paysSnap.empty)return res.json({ok:true,ignorado:true});
        const payDoc=paysSnap.docs[0].data();pedidoId=payDoc.pedidoId;totalEsperado=payDoc.totalCentavos;
        const cred=(await ref('pagamentosCredenciaisLoja',payDoc.estabelecimentoId).get()).data();
        const order=await mp('/v1/orders/'+encodeURIComponent(dataId),null,cred?.mpAccessToken);
        if(order.external_reference!==pedidoId||!B.mpOrderPaid(order,totalEsperado))return res.json({ok:true,ignorado:true});
      }else{
        const payment=await mp('/v1/payments/'+encodeURIComponent(dataId),null);
        if(payment.status!=='approved'||!D.validId(payment.external_reference))return res.json({ok:true,ignorado:true});
        pedidoId=payment.external_reference;totalEsperado=Math.round(Number(payment.transaction_amount)*100);
      }
      const pRef=ref('pedidos',pedidoId);let confirmado=null;
      await db.runTransaction(async tx=>{
        const p=(await tx.get(pRef)).data();if(!p)return;
        const pays=await tx.get(db.collection('pagamentosOnline').where('pedidoId','==',pRef.id));
        const match=pays.docs.find(x=>x.data().gateway==='mercadopago'&&x.data().totalCentavos===totalEsperado);
        if(!match)return;
        const cRef=ref('cobrancasPlataforma','pedido_'+pRef.id),c=await tx.get(cRef);
        tx.update(pRef,{pagamentoOnline:{...(p.pagamentoOnline||{}),status:'pago',pagoEm:Timestamp.now()},atualizadoEm:now()});
        pays.docs.forEach(x=>tx.update(x.ref,x.id===match.id?{status:'pago',pagoEm:Timestamp.now(),webhookStatus:'confirmado',webhookEm:Timestamp.now(),atualizadoEm:now()}:{status:x.data().status==='pago'?'pago':'expirado',atualizadoEm:now()}));
        if(c.exists&&c.data().status==='aberta')tx.update(cRef,{status:'paga_gateway',atualizadoEm:now()});
        confirmado={estabelecimentoId:p.estabelecimentoId};
      });
      await logWebhook('mercadopago',tipo||acao,dataId,pedidoId,confirmado?'confirmado':'ignorado',confirmado?.estabelecimentoId);
      return res.json({ok:true});
    }catch(_){return res.status(500).json({erro:'falha'})}
  });
  const registrarTokenPush=op(['motoboy','motoboy_proprio'],async(a,d)=>{
    const token=D.clean(d.token,300);need(/^ExponentPushToken\[.+\]$/.test(token)||/^ExpoPushToken\[.+\]$/.test(token),'Token de notificação inválido.');
    await ref('pushTokens',a.uid).set({motoboyId:a.entidadeId,token,atualizadoEm:now()},{merge:true});
    return {ok:true};
  });
  return {salvarPagamentoOnline,fecharCobrancas,registrarBaixaCobranca,verificarAtrasos,definirCarteiraLoja,criarPagamentoOnline,webhookAsaas,iniciarConexaoMercadoPago,callbackMercadoPago,webhookMercadoPago,registrarTokenPush,readGateway};
};
