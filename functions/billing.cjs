const {FieldValue,Timestamp}=require('firebase-admin/firestore');
const {onCall:rawOnCall,onRequest,HttpsError}=require('firebase-functions/v2/https');
const onCall=require('./observability.cjs').guardedOnCall(rawOnCall);
const D=require('./domain.cjs'),B=require('./billing-domain.cjs'),M=require('./menu-domain.cjs'),MP=require('./mp-panel-domain.cjs');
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
      const draft=(await tx.get(ref('cardapios',f.estabelecimentoId))).data(),store=(await tx.get(ref('estabelecimentos',f.estabelecimentoId))).data();
      tx.update(fRef,{status:'pago',pagoEm:now(),formaPagamento:forma,atualizadoEm:now()});
      entries.docs.forEach(x=>tx.update(x.ref,{status:'paga',atualizadoEm:now()}));
      const overdue=others.docs.some(x=>x.id!==fRef.id&&(x.data().vencimentoEm?.toMillis?.()||0)<Date.now());
      if(!overdue){tx.update(ref('estabelecimentos',f.estabelecimentoId),{pausadaCobranca:false,atualizadoEm:now()});if(draft?.slugReservado)tx.set(ref('cardapiosPublicos',draft.slugReservado),{producaoAtiva:store?.producaoAtiva===true,vitrine:store?.ativo===true&&store?.producaoAtiva===true},{merge:true})}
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
      const expirado=existing?.expiraEm?.toMillis&&existing.expiraEm.toMillis()<=Date.now();
      // Pix pendente antigo sem QR (checkout manual) ou expirado é substituído
      // por cobrança Pix automática com QR; a antiga é cancelada no MP antes.
      const semQr=d.metodo==='pix_online'&&g.gateway==='mercadopago'&&!existing?.pixCopiaCola;
      if(existing?.invoiceUrl&&existing.status==='pendente'&&!expirado&&!semQr)return {existing};
      if(existing?.status==='criando'&&(existing.criadoEm?.toMillis?.()||0)>Date.now()-600000)need(false,'Pagamento em criação. Aguarde alguns segundos.','aborted');
      tx.set(payRef,{pedidoId:pRef.id,estabelecimentoId:p.estabelecimentoId,estabelecimentoNome:store.nome||'',metodo:d.metodo,gateway:g.gateway,totalCentavos,taxaGatewayCentavos,taxaPlataformaCentavos:taxaPlataforma,parteLojaCentavos:parteLoja,status:'criando',tentativa:(existing?.tentativa||0)+1,criadoEm:now(),atualizadoEm:now()});
      return {substituir:existing?.status==='pendente'?existing:null,tentativa:(existing?.tentativa||0)+1};
    });
    if(claim.existing)return {ok:true,invoiceUrl:claim.existing.invoiceUrl,pixCopiaCola:claim.existing.pixCopiaCola||'',pixQrBase64:claim.existing.pixQrBase64||'',statusPagamento:'aguardando',expiraEm:claim.existing.expiraEm?.toMillis?.()||null,totalCentavos:claim.existing.totalCentavos,taxaGatewayCentavos:claim.existing.taxaGatewayCentavos};
    try{
      if(g.gateway==='mercadopago'){
        const cred=(await ref('pagamentosCredenciaisLoja',p.estabelecimentoId).get()).data();
        need(cred?.mpAccessToken,'Loja ainda não conectou o Mercado Pago.','failed-precondition');
        const email=D.emailValid(D.clean(d.email,254).toLowerCase())?D.clean(d.email,254).toLowerCase():'cliente'+celular+'@tocouchegou.com';
        // Cancela cobrança substituída (Pix sem QR/expirada) p/ não cobrar 2x.
        if(claim.substituir?.gatewayId){try{await mp('/v1/orders/'+encodeURIComponent(claim.substituir.gatewayId)+'/cancel',{},cred.mpAccessToken)}catch(_){/* expirada/sem saldo: segue; webhook antigo não casa com novo gatewayId */}}
        const idem=payRef.id+'-'+(claim.tentativa||1);
        if(d.metodo==='pix_online'){
          const order=await mp('/v1/orders',B.mpPixOrderBody({pedidoId:pRef.id,totalCentavos,marketplaceFeeCentavos:taxaPlataforma+taxaGatewayCentavos,email,nome:p.cliente?.nome}),cred.mpAccessToken,idem);
          const pix=B.mpPixData(order);
          need(order.id&&(pix.pixCopiaCola||pix.ticketUrl),'Mercado Pago não gerou o QR Code Pix. Tente novamente ou escolha outra forma.','failed-precondition');
          const expiraEm=Timestamp.fromMillis(Date.now()+30*60000);
          await payRef.set({pedidoId:pRef.id,estabelecimentoId:p.estabelecimentoId,estabelecimentoNome:store.nome||'',metodo:d.metodo,gateway:'mercadopago',api:'orders',gatewayId:String(order.id),invoiceUrl:pix.ticketUrl,pixCopiaCola:pix.pixCopiaCola,pixQrBase64:pix.pixQrBase64,totalCentavos,taxaGatewayCentavos,taxaPlataformaCentavos:taxaPlataforma,parteLojaCentavos:parteLoja,status:'pendente',tentativa:claim.tentativa||1,expiraEm,criadoEm:now(),atualizadoEm:now()});
          await pRef.update({pagamentoOnline:{metodo:d.metodo,status:'pendente',totalCentavos,taxaGatewayCentavos,expiraEm},atualizadoEm:now()});
          return {ok:true,invoiceUrl:pix.ticketUrl,pixCopiaCola:pix.pixCopiaCola,pixQrBase64:pix.pixQrBase64,statusPagamento:'aguardando',expiraEm:expiraEm.toMillis(),totalCentavos,taxaGatewayCentavos};
        }
        const order=await mp('/v1/orders',B.mpOrderBody({pedidoId:pRef.id,totalCentavos,marketplaceFeeCentavos:taxaPlataforma+taxaGatewayCentavos,metodo:d.metodo,email}),cred.mpAccessToken,idem);
        need(order.id&&order.checkout_url,'Mercado Pago não gerou o checkout.','failed-precondition');
        await payRef.set({pedidoId:pRef.id,estabelecimentoId:p.estabelecimentoId,estabelecimentoNome:store.nome||'',metodo:d.metodo,gateway:'mercadopago',api:'orders',gatewayId:String(order.id),invoiceUrl:order.checkout_url,totalCentavos,taxaGatewayCentavos,taxaPlataformaCentavos:taxaPlataforma,parteLojaCentavos:parteLoja,status:'pendente',tentativa:claim.tentativa||1,criadoEm:now(),atualizadoEm:now()});
        await pRef.update({pagamentoOnline:{metodo:d.metodo,status:'pendente',totalCentavos,taxaGatewayCentavos},atualizadoEm:now()});
        return {ok:true,invoiceUrl:order.checkout_url,statusPagamento:'aguardando',totalCentavos,taxaGatewayCentavos};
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
    }catch(ex){require('./observability.cjs').log('ERROR',{event:'webhook_erro',code:ex?.code||ex?.name||'desconhecido'});return res.status(500).json({erro:'falha'})}
  });

  async function mp(path,body,token,idempotencyKey){
    const key=token||mpAccessToken.value();need(key,'Pagamento online sem credencial Mercado Pago configurada.','failed-precondition');
    const r=await fetch('https://api.mercadopago.com'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,...(idempotencyKey?{'X-Idempotency-Key':idempotencyKey}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
    const data=await r.json().catch(()=>({}));
    need(r.ok,'Mercado Pago recusou a operação.','failed-precondition');
    return data;
  }
  const mpRedirectUri=()=>process.env.MP_REDIRECT_URI||'https://us-central1-tocouchegou.cloudfunctions.net/callbackMercadoPago';
  const maskEmail=e=>{const [u,d]=String(e||'').split('@');return u&&d?u.slice(0,2)+'•••@'+d:''};
  // Identidade da conta MP dona do token: valida o vínculo na API oficial
  // antes de marcar "conectado". Sem identidade válida, não conecta.
  async function mpIdentidade(token){
    const r=await fetch('https://api.mercadolibre.com/users/me',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
    const u=await r.json().catch(()=>({}));
    if(!r.ok||!u.id)return null;
    return {userId:String(u.id),nickname:String(u.nickname||''),nome:[u.first_name,u.last_name].filter(Boolean).join(' '),emailMascarado:maskEmail(u.email)};
  }
  const contaPublica=(store)=>store?.mpConta?{...store.mpConta,conectadoEm:store.mpConectadoEm?.toMillis?.()||null}:(store?.mpUserId?{userId:String(store.mpUserId),nickname:'',nome:'',emailMascarado:'',conectadoEm:null}:null);
  // OAuth da loja: ADM ou a própria loja gera link; state aleatório hasheado, 15 min.
  const iniciarConexaoMercadoPago=op(['adm','estabelecimento'],async(a,d)=>{
    const storeId=a.papel==='estabelecimento'?a.entidadeId:id(d.estabelecimentoId);
    need(mpClientId.value(),'Configure MP_CLIENT_ID nos Secrets antes de conectar lojas.','failed-precondition');
    const store=(await ref('estabelecimentos',storeId).get()).data();
    need(store,'Loja não encontrada.','not-found');
    if(store.mpConectado===true&&d.confirmarTroca!==true)return {ok:false,precisaConfirmar:true,contaAtual:contaPublica(store)};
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
      const conta=await mpIdentidade(tok.access_token);
      if(!conta||(tok.user_id&&conta.userId!==String(tok.user_id)))return res.status(400).send('Não foi possível confirmar a conta Mercado Pago autorizada. Nada foi conectado — tente novamente conferindo a conta da loja.');
      await db.runTransaction(async tx=>{
        tx.set(ref('pagamentosCredenciaisLoja',s.estabelecimentoId),{mpAccessToken:tok.access_token,mpRefreshToken:tok.refresh_token||'',mpUserId:conta.userId,atualizadoEm:now()},{merge:true});
        tx.update(ref('estabelecimentos',s.estabelecimentoId),{mpConectado:true,mpUserId:conta.userId,mpConta:conta,mpConectadoEm:now(),atualizadoEm:now()});
        tx.delete(sRef);audit(tx,s.uid,'conectar_mercado_pago',s.estabelecimentoId);
      });
      const quem=[conta.nome,conta.nickname&&'@'+conta.nickname,conta.emailMascarado].filter(Boolean).join(' · ');
      return res.send('Mercado Pago conectado na conta: '+quem+' (ID '+conta.userId+'). Confira se é a conta da loja. Pode fechar esta página e voltar ao Tocou, Chegou.');
    }catch(ex){require('./observability.cjs').log('ERROR',{event:'webhook_erro',code:ex?.code||ex?.name||'desconhecido'});return res.status(500).send('Falha ao conectar. Tente novamente.')}
  });
  // Confere agora, na API MP, de quem é a conta conectada (token guardado).
  const verificarConexaoMercadoPago=op(['adm','estabelecimento'],async(a,d)=>{
    const storeId=a.papel==='estabelecimento'?a.entidadeId:id(d.estabelecimentoId);
    const cred=(await ref('pagamentosCredenciaisLoja',storeId).get()).data();
    need(cred?.mpAccessToken,'Loja sem conta Mercado Pago conectada.','failed-precondition');
    const conta=await mpIdentidade(cred.mpAccessToken);
    if(!conta){
      await ref('estabelecimentos',storeId).update({mpConectado:false,atualizadoEm:now()});
      return {ok:false,valida:false,mensagem:'O Mercado Pago não reconheceu mais esta conexão. Reconecte conferindo a conta da loja.'};
    }
    await ref('estabelecimentos',storeId).update({mpConectado:true,mpUserId:conta.userId,mpConta:conta,mpVerificadoEm:now(),atualizadoEm:now()});
    return {ok:true,valida:true,conta};
  });

  // Painel profissional MP: dados reais da API com token OAuth da loja.
  // Identidade + payments search (liquido, taxas, money_release_date,
  // estornos/chargebacks). Saldo: tenta endpoint da conta; se a conta nao
  // liberar, devolve estado claro em vez de inventar. Loja so ve a dela.
  const painelMercadoPago=op(['adm','estabelecimento'],async(a,d)=>{
    const storeId=a.papel==='estabelecimento'?a.entidadeId:id(d.estabelecimentoId);
    const store=(await ref('estabelecimentos',storeId).get()).data();need(store,'Loja não encontrada.','not-found');
    const cred=(await ref('pagamentosCredenciaisLoja',storeId).get()).data();
    need(cred?.mpAccessToken,'Loja sem conta Mercado Pago conectada.','failed-precondition');
    const dias=[7,30,90].includes(Number(d.dias))?Number(d.dias):30;
    const conta=await mpIdentidade(cred.mpAccessToken);
    if(!conta)return {ok:false,valida:false,mensagem:'O Mercado Pago não reconheceu mais esta conexão. Reconecte conferindo a conta da loja.'};
    const begin=new Date(Date.now()-dias*86400000).toISOString();
    let rows=[],total=0,pagamentosErro='';
    try{
      const data=await mp('/v1/payments/search?sort=date_created&criteria=desc&range=date_created&begin_date='+encodeURIComponent(begin)+'&end_date='+encodeURIComponent(new Date().toISOString())+'&limit=100&offset=0',null,cred.mpAccessToken);
      // A conta conectada pode ter movimentação pessoal: só entra pagamento
      // cuja referência é um pedido real da plataforma desta loja.
      const paysSnap=await db.collection('pagamentosOnline').where('estabelecimentoId','==',storeId).get();
      const pedidoIds=new Set(paysSnap.docs.map(x=>x.data().pedidoId).filter(Boolean));
      rows=MP.onlyPlatformRows((data.results||[]).map(MP.paymentRow),pedidoIds);total=rows.length;
    }catch(_){pagamentosErro='A API de pagamentos do Mercado Pago não respondeu agora. Tente atualizar em instantes.'}
    // Saldo da conta é da conta inteira (inclui uso pessoal): não exibimos
    // como valor da loja. Valores aqui são só dos pedidos da plataforma.
    const saldo=null,saldoEstado='somente_plataforma';
    await ref('estabelecimentos',storeId).update({mpConectado:true,mpUserId:conta.userId,mpConta:conta,mpVerificadoEm:now(),atualizadoEm:now()});
    return {ok:true,valida:true,loja:{id:storeId,nome:store.nome||''},conta,dias,total,rows,resumo:MP.summarize(rows),saldo,saldoEstado,pagamentosErro,atualizadoEm:Date.now()};
  });
  const desconectarMercadoPago=op(['adm','estabelecimento'],async(a,d)=>{
    const storeId=a.papel==='estabelecimento'?a.entidadeId:id(d.estabelecimentoId);
    await db.runTransaction(async tx=>{
      tx.delete(ref('pagamentosCredenciaisLoja',storeId));
      tx.update(ref('estabelecimentos',storeId),{mpConectado:false,mpUserId:'',mpConta:null,mpConectadoEm:null,atualizadoEm:now()});
      audit(tx,a.uid,'desconectar_mercado_pago',storeId);
    });
    return {ok:true};
  });
  const webhookMercadoPago=onRequest({region:'us-central1',invoker:'public'},async(req,res)=>{
    try{
      const secret=mpWebhookSecret.value(),sig=String(req.get('x-signature')||''),reqId=String(req.get('x-request-id')||'');
      const dataId=String(req.body?.data?.id||req.query['data.id']||'');
      if(secret){const parts=Object.fromEntries(sig.split(',').map(x=>x.trim().split('=')));const manifest='id:'+dataId+';request-id:'+reqId+';ts:'+(parts.ts||'')+';';const expected=createHmac('sha256',secret).update(manifest).digest('hex');if(!parts.v1||parts.v1.length!==expected.length||!timingSafeEqual(Buffer.from(parts.v1),Buffer.from(expected)))return res.status(401).json({erro:'nao autorizado'})}
      const tipo=String(req.body?.type||''),acao=String(req.body?.action||'');
      if(tipo==='mp-connect'||acao.startsWith('application.')){
        const mpUserId=String(req.body?.user_id||dataId||'');
        let lojaId='';
        if(mpUserId){const snap=await db.collection('estabelecimentos').where('mpUserId','==',mpUserId).limit(1).get();if(!snap.empty){lojaId=snap.docs[0].id;
          if(acao==='application.deauthorized'){await db.runTransaction(async tx=>{tx.delete(ref('pagamentosCredenciaisLoja',lojaId));tx.update(ref('estabelecimentos',lojaId),{mpConectado:false,mpUserId:'',mpConta:null,mpConectadoEm:null,atualizadoEm:now()})});}
          else await ref('estabelecimentos',lojaId).update({mpVinculoWebhookEm:now(),atualizadoEm:now()});
        }}
        await logWebhook('mercadopago','mp-connect:'+(acao||tipo),mpUserId,'',acao==='application.deauthorized'?'desvinculado':'vinculado',lojaId);
        return res.json({ok:true});
      }
      if(!dataId||!(tipo==='order'||acao.startsWith('order')||tipo==='payment'||acao.startsWith('payment')))return res.json({ok:true,ignorado:true});
      let pedidoId,totalEsperado=null;
      if(tipo==='order'||acao.startsWith('order')){
        // Orders: data.id é a order; busca com token da loja dona do pagamento.
        const paysSnap=await db.collection('pagamentosOnline').where('gatewayId','==',dataId).limit(1).get();
        if(paysSnap.empty){
          // Recarga de saldo: order na conta da plataforma, crédito idempotente.
          const recSnap=await db.collection('recargasSaldo').where('gatewayId','==',dataId).limit(1).get();
          if(recSnap.empty)return res.json({ok:true,ignorado:true});
          const recDoc=recSnap.docs[0],rec=recDoc.data();
          const order=await mp('/v1/orders/'+encodeURIComponent(dataId),null);
          if(order.external_reference!==recDoc.id||!B.mpOrderPaid(order,rec.totalCentavos))return res.json({ok:true,ignorado:true});
          let creditado=false;
          await db.runTransaction(async tx=>{
            const cur=(await tx.get(recDoc.ref)).data();if(!cur||cur.status==='pago')return;
            const eRef=ref('estabelecimentos',cur.estabelecimentoId),e=(await tx.get(eRef)).data();
            if(!e)return;
            const saldo=e.financeiroRevisado===true?Number(e.saldoCentavos||0):0;
            tx.update(eRef,{saldoCentavos:saldo+cur.valorCentavos,financeiroRevisado:true,atualizadoEm:now()});
            tx.update(recDoc.ref,{status:'pago',pagoEm:Timestamp.now(),webhookStatus:'confirmado',webhookEm:Timestamp.now(),saldoAposCentavos:saldo+cur.valorCentavos,atualizadoEm:now()});
            tx.set(ref('lancamentos','recarga_'+recDoc.id),{tipo:'credito_recarga_mp',estabelecimentoId:cur.estabelecimentoId,recargaId:recDoc.id,valorCentavos:cur.valorCentavos,taxaGatewayCentavos:cur.taxaGatewayCentavos,criadoEm:now()});
            creditado=true;
          });
          await logWebhook('mercadopago',tipo||acao,dataId,'recarga:'+recDoc.id,creditado?'confirmado':'ignorado',rec.estabelecimentoId);
          return res.json({ok:true});
        }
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
    }catch(ex){require('./observability.cjs').log('ERROR',{event:'webhook_erro',code:ex?.code||ex?.name||'desconhecido'});return res.status(500).json({erro:'falha'})}
  });
  const registrarTokenPush=op(['motoboy','motoboy_proprio'],async(a,d)=>{
    const token=D.clean(d.token,300);need(/^ExponentPushToken\[.+\]$/.test(token)||/^ExpoPushToken\[.+\]$/.test(token),'Token de notificação inválido.');
    await ref('pushTokens',a.uid).set({motoboyId:a.entidadeId,token,atualizadoEm:now()},{merge:true});
    return {ok:true};
  });

  // Recarga de saldo da loja via Mercado Pago (conta da plataforma).
  // Loja paga valor + taxa gateway; webhook credita o valor cheio no saldo.
  const criarRecargaSaldo=op(['estabelecimento','adm'],async(a,d)=>{
    const storeId=a.papel==='adm'?id(d.estabelecimentoId):a.entidadeId;
    need(B.recargaValida(d.valorCentavos,d.metodo),'Informe valor entre R$ 10 e R$ 5.000 e método Pix, débito ou crédito.');
    need(D.validId(d.requestId),'Identificador da recarga inválido.');
    const g=await readGateway();
    need(g.ativo===true&&g.gateway==='mercadopago','Pagamento online desligado. Ative o Mercado Pago em Configurações.','failed-precondition');
    need(mpAccessToken.value(),'Mercado Pago sem credencial da plataforma configurada.','failed-precondition');
    const store=(await ref('estabelecimentos',storeId).get()).data();
    need(store?.ativo===true,'Restaurante indisponível.','permission-denied');
    const {totalCentavos,taxaGatewayCentavos}=B.grossUp(d.valorCentavos,d.metodo,g);
    const recRef=ref('recargasSaldo',storeId+'_'+d.requestId);
    const claim=await db.runTransaction(async tx=>{
      const existing=(await tx.get(recRef)).data();
      if(existing?.status==='pago')return {pago:true};
      if(existing?.invoiceUrl&&existing.status==='pendente')return {existing};
      if(existing?.status==='criando'&&(existing.criadoEm?.toMillis?.()||0)>Date.now()-600000)need(false,'Recarga em criação. Aguarde alguns segundos.','aborted');
      tx.set(recRef,{estabelecimentoId:storeId,estabelecimentoNome:store.nome||'',valorCentavos:d.valorCentavos,metodo:d.metodo,gateway:'mercadopago',totalCentavos,taxaGatewayCentavos,status:'criando',criadoEm:now(),atualizadoEm:now()});
      return {};
    });
    if(claim.pago)return {ok:true,status:'pago'};
    if(claim.existing)return {ok:true,invoiceUrl:claim.existing.invoiceUrl,totalCentavos:claim.existing.totalCentavos,taxaGatewayCentavos:claim.existing.taxaGatewayCentavos,valorCentavos:claim.existing.valorCentavos};
    try{
      const email=D.emailValid(store.email||'')?store.email:'loja'+storeId.slice(-8)+'@tocouchegou.com';
      const order=await mp('/v1/orders',B.mpOrderBody({pedidoId:recRef.id,totalCentavos,metodo:d.metodo,email,titulo:'Recarga de saldo Tocou, Chegou',descricao:'Recarga de saldo Tocou, Chegou'}),null,recRef.id);
      need(order.id&&order.checkout_url,'Mercado Pago não gerou o checkout.','failed-precondition');
      await recRef.update({gatewayId:String(order.id),invoiceUrl:order.checkout_url,status:'pendente',atualizadoEm:now()});
      audit2(a.uid,'criar_recarga_saldo',recRef.id);
      return {ok:true,invoiceUrl:order.checkout_url,totalCentavos,taxaGatewayCentavos,valorCentavos:d.valorCentavos};
    }catch(ex){await recRef.set({status:'erro',atualizadoEm:now()},{merge:true}).catch(()=>{});throw ex}
  });
  const audit2=(uid,action,target)=>db.collection('auditoria').add({uid,acao:action,alvo:target,criadoEm:now()}).catch(()=>{});
  // Repasse Pix ao motoboy via Payouts MP. Produção exige liberação comercial
  // e assinatura do corpo (X-signature) do MP: sem MP_PAYOUTS_ATIVO=1 o
  // repasse fica pendente registrado, nunca marcado pago sem confirmação.
  async function tentarRepasse(repRef){
    const claim=await db.runTransaction(async tx=>{
      const r=(await tx.get(repRef)).data();if(!r||r.status==='pago')return null;
      if(r.status==='processando'&&(r.tentativaEm?.toMillis?.()||0)>Date.now()-600000)return null;
      tx.update(repRef,{status:'processando',tentativaEm:now(),atualizadoEm:now()});return r;
    });
    if(!claim)return {ok:true,ignorado:true};
    // Fonte: conta MP da loja (token OAuth dela) quando o repasse nasceu
    // sem saldo prévio; legado usa a conta da plataforma. Payouts em
    // produção exige liberação comercial + assinatura do MP: sem isso,
    // fica pendente e nunca é marcado pago sem confirmação do MP.
    let fonteToken=mpAccessToken.value();
    if(claim.fontePagamento==='mercado_pago_loja'){const cred=(await ref('pagamentosCredenciaisLoja',claim.estabelecimentoId).get()).data();fonteToken=cred?.mpAccessToken||''}
    if(process.env.MP_PAYOUTS_ATIVO!=='1'||!fonteToken){
      await repRef.update({status:'pendente',motivo:fonteToken?'aguardando_liberacao_payouts_mp':'loja_sem_mercado_pago_conectado',atualizadoEm:now()});
      return {ok:true,status:'pendente',motivo:fonteToken?'aguardando_liberacao_payouts_mp':'loja_sem_mercado_pago_conectado'};
    }
    try{
      const moto=(await ref('motoboys',claim.motoboyId).get()).data();
      need(moto?.pix,'Motoboy sem chave Pix cadastrada.','failed-precondition');
      const body=B.mpPayoutBody({entregaId:repRef.id,valorCentavos:claim.valorCentavos,chavePix:moto.pix,notificationUrl:'https://us-central1-tocouchegou.cloudfunctions.net/webhookMercadoPago'});
      const r=await fetch('https://api.mercadopago.com/v1/payouts',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+fonteToken,'X-Idempotency-Key':'repasse-'+repRef.id,'X-enforce-signature':process.env.MP_PAYOUT_SIGNATURE?'true':'false',...(process.env.MP_PAYOUT_SIGNATURE?{'X-signature':process.env.MP_PAYOUT_SIGNATURE}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
      const data=await r.json().catch(()=>({}));
      need(r.ok,'Mercado Pago recusou o repasse.','failed-precondition');
      await repRef.update({status:'enviado',gatewayId:String(data.id||''),enviadoEm:now(),atualizadoEm:now()});
      return {ok:true,status:'enviado'};
    }catch(ex){
      await repRef.update({status:'pendente',motivo:'falha_payout_mp',atualizadoEm:now()}).catch(()=>{});
      return {ok:false,status:'pendente'};
    }
  }
  const processarRepasseMotoboy=admin(async(a,d)=>{
    const repRef=ref('repassesMotoboy',id(d.id));
    const r=await tentarRepasse(repRef);audit2(a.uid,'processar_repasse',repRef.id);return r;
  });
  // Sem trigger Firestore (deploy Eventarc): repasse nasce pendente e o ADM processa pelo botão; com Payouts liberado, processarRepasseMotoboy envia o Pix.
  return {criarRecargaSaldo,processarRepasseMotoboy,salvarPagamentoOnline,fecharCobrancas,registrarBaixaCobranca,verificarAtrasos,definirCarteiraLoja,criarPagamentoOnline,webhookAsaas,iniciarConexaoMercadoPago,verificarConexaoMercadoPago,painelMercadoPago,desconectarMercadoPago,callbackMercadoPago,webhookMercadoPago,registrarTokenPush,readGateway};
};
