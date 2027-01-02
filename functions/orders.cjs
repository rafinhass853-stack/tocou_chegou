const {FieldValue,Timestamp}=require('firebase-admin/firestore');
const {onCall:rawOnCall,HttpsError}=require('firebase-functions/v2/https');
const onCall=require('./observability.cjs').guardedOnCall(rawOnCall);
const D=require('./domain.cjs'),M=require('./menu-domain.cjs'),B=require('./billing-domain.cjs'),OS=require('./order-state.cjs');
// Pedidos novos do cardápio: somente Mercado Pago online (Pix/débito/crédito),
// split loja/plataforma. Histórico antigo permanece legível, sem nova cobrança direta.
module.exports=({db,ref,now,need,id,op,audit,readRates,routeMeters,pushTo})=>{
  const checked=fn=>{try{return fn()}catch(e){throw new HttpsError('invalid-argument',e instanceof TypeError?'Dados do pedido inválidos.':e.message)}};
  const evento=(tipo,extra={})=>({tipo,em:Timestamp.now(),...extra});
  async function assertDeliveryPin(orderId,pin,override=false){
    const result=await db.runTransaction(async tx=>{
      const pSnap=await tx.get(ref('pedidos',orderId)),finSnap=await tx.get(ref('pedidosFinanceiro',orderId));
      const p=pSnap.data(),fin=finSnap.data()||{};
      if(!p?.codigoEntrega&&!fin.codigoEntregaHash)return {ok:true};
      const state=D.pinAttemptState(fin);
      if(state.bloqueado)return {ok:false,code:'resource-exhausted',message:'PIN temporariamente bloqueado por tentativas. Aguarde 15 minutos ou peça ajuda à administração.'};
      if(D.deliveryPinMatches(orderId,pin,fin.codigoEntregaHash,p.codigoEntrega)){
        if(state.tentativas||state.bloqueadoAteMs)tx.set(ref('pedidosFinanceiro',orderId),{pinTentativas:0,pinBloqueadoAteMs:0,atualizadoEm:now()},{merge:true});
        return {ok:true};
      }
      if(override)return {ok:false,override:true};
      const tentativas=state.tentativas+1;
      tx.set(ref('pedidosFinanceiro',orderId),{pinTentativas:tentativas,pinBloqueadoAteMs:tentativas>=5?Date.now()+15*60000:0,atualizadoEm:now()},{merge:true});
      return {ok:false,code:'permission-denied',message:tentativas>=5?'PIN bloqueado por 15 minutos após tentativas inválidas.':'Informe o PIN de entrega correto do cliente.'};
    });
    if(!result.ok&&!result.override)need(false,result.message,result.code);
    return result.ok;
  }
  const haversine=(a,b)=>{const R=6371000,d=x=>x*Math.PI/180,dLat=d(b.lat-a.lat),dLng=d(b.lng-a.lng),h=Math.sin(dLat/2)**2+Math.cos(d(a.lat))*Math.cos(d(b.lat))*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.sqrt(h))};
  const point=v=>{const lat=Number(v?.lat),lng=Number(v?.lng);return v?.lat!=null&&v?.lng!=null&&Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lng)&&Math.abs(lng)<=180?{lat,lng}:null};
  // Cerca da loja pode ser círculo ou polígono desenhado pelo ADM: no
  // polígono usa o centro dos pontos como origem aproximada da cotação.
  const storePoint=store=>{const direct=point(store?.cerca);if(direct)return direct;const pts=(Array.isArray(store?.cerca?.pontos)?store.cerca.pontos:[]).map(point).filter(Boolean);return pts.length?{lat:pts.reduce((n,x)=>n+x.lat,0)/pts.length,lng:pts.reduce((n,x)=>n+x.lng,0)/pts.length}:null};
  async function deliveryQuote(store,endereco,rates){
    const texto=D.clean(endereco?.texto,350),numero=D.clean(endereco?.numero,20),complemento=D.clean(endereco?.complemento,180);
    need(texto.length>=8&&numero,'Informe o endereço completo com número para entrega.');
    const bairro=D.clean(endereco?.bairro,80),cidade=D.clean(endereco?.cidade,80),uf=D.clean(endereco?.uf,2).toUpperCase(),cep=D.clean(endereco?.cep,12);
    const textoNorm=texto.toLocaleLowerCase('pt-BR');
    const destino=[texto,numero&&!textoNorm.includes(numero.toLocaleLowerCase('pt-BR'))?'nº '+numero:'',complemento,bairro&&!textoNorm.includes(bairro.toLocaleLowerCase('pt-BR'))?bairro:'',cidade&&!textoNorm.includes(cidade.toLocaleLowerCase('pt-BR'))?cidade+(uf?'/'+uf:''):'',cep&&!texto.includes(cep)?cep:''].filter(Boolean).join(', ');
    let meters=null,origem='google_routes';
    try{meters=await routeMeters({address:store.endereco,...(storePoint(store)||{})},[{address:destino,...(point(endereco)||{})}])}catch(_){meters=null}
    if(meters===null){
      const a=storePoint(store),b=point(endereco);
      if(a&&b){meters=Math.max(300,Math.round(haversine(a,b)*1.3));origem='distancia_aproximada'}
    }
    const enderecoFinal={texto,numero,complemento,bairro,cidade,uf,cep,completo:destino,...(point(endereco)||{})};
    // Entrega própria: cliente vê total único (taxa da loja — maior entre
    // mínima e km x valor/km configurados por ela — + R$1 da plataforma).
    const ownCfg=D.ownDeliveryConfig(store.entregaPropria);
    if(ownCfg){
      const extra=rates.taxaEntregaPropriaCentavos??100;
      const taxaLoja=checked(()=>D.ownDeliveryFee(store.entregaPropria,meters));
      return {endereco:enderecoFinal,distanciaMetros:meters,modoEntrega:'propria',taxaEntregaLojaCentavos:taxaLoja,taxaMinimaLojaCentavos:ownCfg.taxaMinimaCentavos,porKmLojaCentavos:ownCfg.porKmCentavos,taxaEntregaCentavos:taxaLoja+extra,repasseMotoboyCentavos:0,taxaEntregaPlataformaCentavos:extra,origemCotacao:'entrega_propria'};
    }
    need(meters!==null,'Não consegui calcular a entrega para este endereço. Confira o endereço ou escolha retirada.');
    const q=D.quote(meters,1,rates);
    return {endereco:enderecoFinal,distanciaMetros:meters,modoEntrega:'plataforma',taxaEntregaLojaCentavos:0,taxaEntregaCentavos:q.totalCentavos,repasseMotoboyCentavos:q.repasseCentavos,taxaEntregaPlataformaCentavos:q.taxaCentavos,origemCotacao:origem};
  }
  async function publicMenu(slugRaw){
    const slug=checked(()=>M.slug(slugRaw)),menu=(await ref('cardapiosPublicos',slug).get()).data();
    need(menu?.publicado===true,'Cardápio indisponível.','failed-precondition');
    const store=(await ref('estabelecimentos',menu.estabelecimentoId).get()).data();
    need(store?.ativo===true&&store?.pausadaCobranca!==true,'Restaurante indisponível no momento.','failed-precondition');
    need(store?.producaoAtiva===true,'Loja em ativação — pedidos em breve por aqui.','failed-precondition');const aberto=M.openNow(menu.horario);need(aberto.aberto,aberto.motivo||'Restaurante fechado no momento.','failed-precondition');
    return {slug,menu,store,storeId:menu.estabelecimentoId};
  }
  const rateLimit=async(storeId,ip,limites)=>{
    const ms=Date.now(),hour=Math.floor(ms/3600000);
    const refs=[ref('cardapioLimites',M.hash('pedido:'+storeId+':'+hour)),ref('cardapioLimites',M.hash('pedido:'+storeId+':'+hour+':'+ip))];
    await db.runTransaction(async tx=>{
      const snaps=await tx.getAll(...refs);
      snaps.forEach((s,i)=>need((s.data()?.total||0)<limites[i],'Limite de pedidos. Tente mais tarde.','resource-exhausted'));
      snaps.forEach((s,i)=>tx.set(refs[i],{total:FieldValue.increment(1),expiraEm:Timestamp.fromMillis(ms+86400000)},{merge:true}));
    });
  };
  const cotarPedidoPublico=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
    const d=request.data||{},{menu,store,storeId}=await publicMenu(d.slug),rates=await readRates();
    await rateLimit(storeId,String(request.rawRequest?.ip||'desconhecido').slice(0,100),[300,30]);
    const q=d.tipoEntrega==='retirada'?{taxaEntregaCentavos:0,distanciaMetros:0,modoEntrega:'retirada'}:await deliveryQuote(store,d.endereco,rates);
    const gw=(await ref('config','pagamentoOnline').get()).data()||{};const onlineAtivo=gw.ativo===true&&gw.gateway!=='asaas'&&store.mpConectado===true;return {taxaEntregaCentavos:q.taxaEntregaCentavos,distanciaMetros:q.distanciaMetros,modoEntrega:q.modoEntrega,origemCotacao:q.origemCotacao||null,taxaPedidoCentavos:rates.taxaPedidoCentavos??299,pagamentos:['pix_online','debito_online','cartao_online'],pagamentoOnlineAtivo:onlineAtivo,pagamentoOnlineMotivo:onlineAtivo?'':(gw.ativo!==true||gw.gateway==='asaas'?'desligado':'loja_nao_conectada'),gateway:'mercadopago',taxaGatewayPixBps:gw.pixBps??99};
  });
  const criarPedidoPublico=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
    const d=request.data||{};
    if(d.website)return {ok:true}; // honeypot
    need(d.aceite===true,'Confirme o cadastro para fazer o pedido.');
    const {slug,menu,store,storeId}=await publicMenu(d.slug);
    const nome=D.clean(d.cliente?.nome,100);
    need(nome.split(/\s+/).filter(Boolean).length>=2,'Informe seu nome completo.');
    const celular=checked(()=>M.normalizeContact('telefone',d.cliente?.celular));
    const tipoEntrega=d.tipoEntrega==='retirada'?'retirada':'entrega';
    // Novos pedidos: somente digital Mercado Pago. Histórico antigo intacto.
    const gw=(await ref('config','pagamentoOnline').get()).data()||{};need(['pix_online','debito_online','cartao_online'].includes(d.formaPagamento),'Novos pedidos são pagos somente online pelo Mercado Pago (Pix, débito ou crédito online).');need(gw.ativo===true&&gw.gateway!=='asaas','Pagamento online Mercado Pago desligado na plataforma. A loja precisa ativar/configurar para receber pedidos.','failed-precondition');need(store.mpConectado===true,'Esta loja ainda não conectou o Mercado Pago. Ela precisa conectar a conta para receber pedidos.','failed-precondition');
    const trocoParaCentavos=0;
    need(D.safeMoney(trocoParaCentavos),'Valor de troco inválido.');
    const {itens,subtotalCentavos}=checked(()=>M.orderItems(menu,d.itens));
    const rates=await readRates(),taxaPedidoCentavos=rates.taxaPedidoCentavos??299;
    // Cupom da loja ou da plataforma: desconto só sobre produtos, recalculado aqui.
    let cupom=null,descontoCentavos=0;
    if(d.cupomCodigo){const codigo=String(d.cupomCodigo).trim().toUpperCase().replace(/\s+/g,'');
      for(const r of [ref('cupons',storeId+'_'+codigo),ref('cupons','plataforma_'+codigo)]){const snap=await r.get();if(snap.exists){cupom={ref:r,...snap.data()};break}}
      need(cupom,'Cupom não encontrado para esta loja.','not-found');
      descontoCentavos=checked(()=>M.couponDiscount(cupom,subtotalCentavos));}
    await rateLimit(storeId,String(request.rawRequest?.ip||'desconhecido').slice(0,100),[200,10]);
    const q=tipoEntrega==='retirada'?{endereco:null,distanciaMetros:0,taxaEntregaCentavos:0,taxaEntregaLojaCentavos:0,repasseMotoboyCentavos:0,taxaEntregaPlataformaCentavos:0,modoEntrega:'retirada',origemCotacao:'retirada'}:await deliveryQuote(store,d.endereco,rates);
    const totalCentavos=subtotalCentavos-descontoCentavos+q.taxaEntregaCentavos+taxaPedidoCentavos;
    need(!trocoParaCentavos||trocoParaCentavos>=totalCentavos,'O troco deve ser para um valor igual ou maior que o total.');
    const requestId=id(d.requestId),pRef=ref('pedidos',storeId+'_'+requestId);
    const existing=await pRef.get();
    if(existing.exists){need(existing.data().cliente?.celular===celular&&existing.data().slug===slug,'Pedido não encontrado para este celular.','not-found');const fin=(await ref('pedidosFinanceiro',pRef.id).get()).data()||{};return {ok:true,id:pRef.id,status:existing.data().status,totalCentavos:existing.data().totalCentavos,codigoEntrega:fin.codigoEntregaPrivado||existing.data().codigoEntrega||'',existente:true}}
    const cliente={nome,tipoContato:'telefone',contato:celular,formaPagamento:d.formaPagamento};
    let clienteUid=null;if(request.auth?.uid){const acc=(await ref('acessos',request.auth.uid).get()).data();const conta=acc?.papel==='cliente'?(await ref('clientesConta',request.auth.uid).get()).data():null;if(conta?.ativo===true&&conta.celular===celular)clienteUid=request.auth.uid;}
    const cRef=ref('clientesCardapio',M.customerId(storeId,cliente)),codigoEntrega=D.deliveryPin();
    await db.runTransaction(async tx=>{
      const again=await tx.get(pRef);if(again.exists){need(again.data().cliente?.celular===celular,'Pedido não encontrado para este celular.','not-found');return}
      const cupomAtual=cupom?(await tx.get(cupom.ref)).data():null;if(cupom)checked(()=>M.couponDiscount(cupomAtual,subtotalCentavos));
      const old=(await tx.get(cRef)).data();const contaRef=clienteUid?ref('clientesConta',clienteUid):null;const contaAtual=contaRef?(await tx.get(contaRef)).data():null;
      const enderecos=old?.enderecos||[];
      if(q.endereco&&!enderecos.some(e=>e.completo===q.endereco.completo||e.texto===q.endereco.texto))
        enderecos.unshift({rotulo:'Entrega',logradouro:q.endereco.texto,numero:q.endereco.numero,bairro:q.endereco.bairro||'',cidade:q.endereco.cidade||store.cidade||'',uf:q.endereco.uf||'SP',cep:q.endereco.cep||'',complemento:q.endereco.complemento,texto:q.endereco.texto,completo:q.endereco.completo,...(q.endereco.lat!=null?{lat:q.endereco.lat,lng:q.endereco.lng}:{})});
      const record={...cliente,estabelecimentoId:storeId,nomeEstabelecimento:store.nome,enderecos:enderecos.slice(0,5),status:old?.status==='inativo'?'pendente':(old?.status||'confirmado'),origem:old?.origem||'cardapio',aceiteVersao:1,aceiteEm:old?.aceiteEm||now(),marketingSolicitado:old?.marketingSolicitado||false,marketingAutorizado:old?.marketingAutorizado||false,ultimoPedidoEm:now(),atualizadoEm:now(),...(old?{}:{criadoEm:now()})};
      tx.set(cRef,record,{merge:true});
      // Cliente logado: endereço do pedido (com coordenadas) vira o salvo da conta única.
      if(contaRef&&q.endereco){const salvos=(contaAtual?.enderecos||[]).filter(e=>e.texto!==q.endereco.texto);tx.set(contaRef,{nome,enderecos:[{rotulo:'Casa',texto:q.endereco.texto,numero:q.endereco.numero,complemento:q.endereco.complemento,bairro:q.endereco.bairro||'',cidade:q.endereco.cidade||'',uf:q.endereco.uf||'',cep:q.endereco.cep||'',...(q.endereco.lat!=null?{lat:q.endereco.lat,lng:q.endereco.lng}:{})},...salvos].slice(0,5),atualizadoEm:now()},{merge:true})}
      if(cupom)tx.update(cupom.ref,{usos:(cupomAtual.usos||0)+1,atualizadoEm:now()});
      tx.create(pRef,{...(clienteUid?{clienteUid}:{}),...(cupom?{cupom:{codigo:cupom.codigo,escopo:cupom.escopo,descontoCentavos}}:{}),descontoCentavos,codigoEntregaDefinido:true,statusEm:now(),estabelecimentoId:storeId,estabelecimentoNome:store.nome,slug,clienteId:cRef.id,cliente:{nome,celular},itens,tipoEntrega,modoEntrega:q.modoEntrega,endereco:q.endereco,distanciaMetros:q.distanciaMetros,subtotalCentavos,taxaEntregaCentavos:q.taxaEntregaCentavos,taxaPedidoCentavos,totalCentavos,formaPagamento:d.formaPagamento,pagamentoDiretoRestaurante:false,trocoParaCentavos,observacoes:D.clean(d.observacoes,300),status:'novo',eventos:[evento('novo')],criadoEm:now(),atualizadoEm:now()});
      tx.create(ref('pedidosFinanceiro',pRef.id),{descontoCentavos,cupomEscopo:cupom?.escopo||null,estabelecimentoId:storeId,modoEntrega:q.modoEntrega,taxaEntregaLojaCentavos:q.taxaEntregaLojaCentavos||0,taxaMinimaLojaCentavos:q.taxaMinimaLojaCentavos||0,porKmLojaCentavos:q.porKmLojaCentavos||0,subtotalCentavos,taxaEntregaCentavos:q.taxaEntregaCentavos,taxaPedidoCentavos,taxaEntregaPlataformaCentavos:q.taxaEntregaPlataformaCentavos,repasseMotoboyCentavos:q.repasseMotoboyCentavos,totalCentavos,formaPagamento:d.formaPagamento,codigoEntregaPrivado:codigoEntrega,codigoEntregaHash:D.deliveryPinHash(pRef.id,codigoEntrega),pinTentativas:0,criadoEm:now()});
    });
    const criado=(await pRef.get()).data(),finCriado=(await ref('pedidosFinanceiro',pRef.id).get()).data()||{};if(pushTo&&store.authUid)pushTo([store.authUid],'Novo pedido Tocou, Chegou',nome+' · '+store.nome,'/loja/pedidos');return {ok:true,id:pRef.id,status:'novo',totalCentavos,descontoCentavos,taxaEntregaCentavos:q.taxaEntregaCentavos,taxaPedidoCentavos,subtotalCentavos,codigoEntrega:finCriado.codigoEntregaPrivado||criado?.codigoEntrega||codigoEntrega,tempoPreparoMinutos:menu.tempoPreparoMinutos||30};
  });
  const consultarPedidoPublico=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
    const d=request.data||{},celular=checked(()=>M.normalizeContact('telefone',d.celular)),slugConsulta=checked(()=>M.slug(d.slug));
    const p=(await ref('pedidos',id(d.id)).get()).data();
    if(!(p&&p.slug===slugConsulta&&p.cliente?.celular===celular)){
      // Só tentativa inválida grava contador (anti-enumeração); polling
      // legítimo de Pix/acompanhamento não escreve a cada consulta.
      await rateLimit('consulta:'+slugConsulta,String(request.rawRequest?.ip||'desconhecido').slice(0,100),[600,180]);
      need(false,'Pedido não encontrado para este celular.','not-found');
    }
    const etapas=['novo','aceito','preparando','pronto','saiu_para_entrega','entregue'];
    let motoboyLocal=null,entregaId=p.entregaId||null,temFotoEntrega=false;
    if(entregaId){const ent=(await ref('entregas',entregaId).get()).data();temFotoEntrega=!!ent?.fotoEntrega?.path;
      if(ent?.motoboyUid&&['aceita','coletada','em_transporte'].includes(ent.status)){const pres=(await ref('presencas',ent.motoboyUid).get()).data();
        if(pres?.online&&pres.lat!=null&&pres.atualizadoEm?.toMillis()>Date.now()-180000)motoboyLocal={lat:pres.lat,lng:pres.lng,em:pres.atualizadoEm.toMillis()};}}
    const finDoc=(await ref('pedidosFinanceiro',d.id).get()).data()||{};const storeDoc=(await ref('estabelecimentos',p.estabelecimentoId).get()).data();
    const lojaLocal=storeDoc?.cerca?.lat!=null?{lat:storeDoc.cerca.lat,lng:storeDoc.cerca.lng}:null;
    return {id:d.id,descontoCentavos:p.descontoCentavos||0,cupom:p.cupom||null,avaliado:!!p.avaliadoEm,entregaId,temFotoEntrega,motoboyLocal,lojaLocal,destinoLocal:p.endereco?.lat!=null?{lat:p.endereco.lat,lng:p.endereco.lng}:null,status:p.status,pagamentoOnline:p.pagamentoOnline||null,totalCentavos:p.totalCentavos,itens:p.itens,tipoEntrega:p.tipoEntrega,formaPagamento:p.formaPagamento,criadoEm:p.criadoEm?.toMillis?.()||null,codigoEntrega:finDoc.codigoEntregaPrivado||p.codigoEntrega||'',timeline:etapas.map(e=>({status:e,em:(p.eventos||[]).find(x=>x.tipo===e)?.em?.toMillis?.()||null,concluida:etapas.indexOf(p.status)>=etapas.indexOf(e)&&!['recusado','cancelado'].includes(p.status)})),eventos:(p.eventos||[]).map(x=>({tipo:x.tipo,em:x.em?.toMillis?.()||null}))};
  });
  const transitions=OS.ORDER_TRANSITIONS;
  const atualizarPedido=op(['estabelecimento','adm'],async(a,d)=>{
    const storeId=a.papel==='adm'?id(d.estabelecimentoId):a.entidadeId,pRef=ref('pedidos',id(d.id));
    if(d.status==='entregue'){
      const before=(await pRef.get()).data();
      need(before&&before.estabelecimentoId===storeId,'Pedido não autorizado.','permission-denied');
      if(before.tipoEntrega!=='retirada'&&(before.codigoEntrega||before.codigoEntregaDefinido)){
        const override=a.papel==='adm'&&d.overridePin===true&&D.clean(d.motivoOverride,200).length>=3;
        await assertDeliveryPin(pRef.id,d.codigoEntrega,override);
      }
    }
    return db.runTransaction(async tx=>{
      const p=(await tx.get(pRef)).data();
      need(p&&p.estabelecimentoId===storeId,'Pedido não autorizado.','permission-denied');
      const store=(await tx.get(ref('estabelecimentos',storeId))).data();
      need(store?.ativo===true,'Restaurante indisponível.','permission-denied');
      if(d.status==='aceito'&&['pix_online','debito_online','cartao_online'].includes(p.formaPagamento))need(p.pagamentoOnline?.status==='pago','Pedido online ainda não pago. Aguarde a confirmação do pagamento.','failed-precondition');
      if(d.status==='aceito')need(store.pausadaCobranca!==true,'Loja pausada por cobrança. Regularize para aceitar pedidos.','permission-denied');
      if(d.entregaId){need(D.validId(d.entregaId),'Entrega inválida.');const entrega=(await tx.get(ref('entregas',d.entregaId))).data();need(entrega&&entrega.estabelecimentoId===storeId&&entrega.pedidoId===pRef.id,'Entrega não pertence a este pedido.','permission-denied')}
      if(p.status===d.status&&!d.entregaId)return {ok:true,status:p.status};
      need(p.status===d.status||transitions[p.status]?.includes(d.status),'Transição não permitida para este pedido.','failed-precondition');
      const cRef=ref('cobrancasPlataforma','pedido_'+pRef.id),charge=await tx.get(cRef);
      const cupomRef=p.cupom?.codigo?ref('cupons',(p.cupom.escopo==='plataforma'?'plataforma':storeId)+'_'+p.cupom.codigo):null,cupomSnap=cupomRef?await tx.get(cupomRef):null;
      if(d.status==='aceito'&&!charge.exists){const fin=(await tx.get(ref('pedidosFinanceiro',pRef.id))).data()||{};const taxaPedido=p.taxaPedidoCentavos||299,taxaEntrega=fin.taxaEntregaPlataformaCentavos||0;tx.create(cRef,{estabelecimentoId:storeId,estabelecimentoNome:store.nome||'',pedidoId:pRef.id,tipo:'pedido',taxaPedidoCentavos:taxaPedido,taxaEntregaPlataformaCentavos:taxaEntrega,totalCentavos:B.platformFeeCents(taxaPedido,taxaEntrega),periodo:B.periodKey(),status:p.pagamentoOnline?.status==='pago'?'paga_gateway':'aberta',criadoEm:now(),atualizadoEm:now()})}
      if(['cancelado','recusado'].includes(d.status)&&charge.exists&&charge.data().status==='aberta')tx.update(cRef,{status:'cancelada',atualizadoEm:now()});
      if(['cancelado','recusado'].includes(d.status)&&cupomSnap?.exists&&!p.cupomLiberado)tx.update(cupomRef,{usos:Math.max(0,(cupomSnap.data().usos||0)-1),atualizadoEm:now()});
      // Cancelar pedido PAGO não conclui reembolso: nasce solicitação
      // idempotente; só webhook/consulta MP confirma (billing.cjs).
      let reembolsoSolicitado=false;
      if(['cancelado','recusado'].includes(d.status)&&p.pagamentoOnline?.status==='pago'){reembolsoSolicitado=true;tx.set(ref('reembolsos',pRef.id),{pedidoId:pRef.id,estabelecimentoId:storeId,status:'solicitado',solicitadoPor:a.uid,solicitadoEm:now(),atualizadoEm:now()},{merge:true})}
      // PIN obrigatório p/ concluir ENTREGA com PIN (ausente ou errado
      // rejeita). Retirada é fluxo distinto: loja confirma a retirada sem
      // PIN de entrega. Override só ADM, explícito e auditado.
      if(d.status==='entregue'&&p.tipoEntrega!=='retirada'&&(p.codigoEntrega||p.codigoEntregaDefinido)){
        const finPin=(await tx.get(ref('pedidosFinanceiro',pRef.id))).data()||{};
        const pinOk=D.deliveryPinMatches(pRef.id,d.codigoEntrega,finPin.codigoEntregaHash,p.codigoEntrega);
        const override=a.papel==='adm'&&d.overridePin===true&&D.clean(d.motivoOverride,200).length>=3;
        need(pinOk||override,'Informe o PIN de entrega correto do cliente.','permission-denied');
        if(override&&!pinOk)audit(tx,a.uid,'override_pin_entrega',pRef.id);
      }tx.update(pRef,{status:d.status,statusEm:now(),...(reembolsoSolicitado?{pagamentoOnline:{...(p.pagamentoOnline||{}),status:'reembolso_solicitado'}}:{}),...(d.entregaId?{entregaId:d.entregaId}:{}),eventos:FieldValue.arrayUnion(evento(d.status)),...(['cancelado','recusado'].includes(d.status)&&p.cupom?{cupomLiberado:true}:{}),atualizadoEm:now()});
      audit(tx,a.uid,'pedido_'+d.status,pRef.id);return {ok:true,status:d.status,clienteUid:p.clienteUid||null};
    }).then(r=>{if(pushTo&&r.clienteUid)pushTo([r.clienteUid],'Seu pedido atualizou','Status: '+r.status,'/cliente');return {ok:true,status:r.status}});
  });
  return {cotarPedidoPublico,criarPedidoPublico,consultarPedidoPublico,atualizarPedido};
};
