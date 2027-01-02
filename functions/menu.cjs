const {getStorage}=require('firebase-admin/storage');
const {FieldValue,Timestamp}=require('firebase-admin/firestore');
const {onCall:rawOnCall,HttpsError}=require('firebase-functions/v2/https');
const onCall=require('./observability.cjs').guardedOnCall(rawOnCall);
const {randomUUID}=require('node:crypto');
const M=require('./menu-domain.cjs');
module.exports=({db,ref,now,need,id,op,admin,audit})=>{
  const storeOnly=fn=>op(['estabelecimento','adm'],fn);
  // ADM viewing a store acts on its behalf only with explicit estabelecimentoId; store users always use their own entity.
  const storeIdOf=(a,d)=>a.papel==='adm'?id(d?.estabelecimentoId):a.entidadeId;
  const checked=fn=>{try{return fn()}catch(e){throw new HttpsError('invalid-argument',e instanceof TypeError?'Dados do formulário inválidos.':e.message)}};
  const planRef=s=>ref('planosCardapio',s),draftRef=s=>ref('cardapios',s),publicRef=s=>ref('cardapiosPublicos',s),vitrineRef=s=>ref('vitrinePublica',s),mediaRef=(s,i)=>db.doc('cardapiosMidias/'+s+'/arquivos/'+i);
  const metricRef=s=>ref('cardapioMetricas',s),countRef=s=>ref('cardapioMidiaContagem',s);
  // Cardápio gratuito para todos os restaurantes: sem trava de plano.
  const activeStore=s=>need(s?.ativo===true,'Estabelecimento indisponível.','permission-denied');
  const bucket=()=>getStorage().bucket(process.env.GCLOUD_PROJECT==='demo-tocou-chegou'?'demo-tocou-chegou.appspot.com':'tocouchegou.firebasestorage.app');
  const customerRef=(s,c)=>ref('clientesCardapio',M.customerId(s,c));
  function metric(tx,storeId,store,old,next){
    const before=M.customerCounts(old),after=M.customerCounts(next),delta={};
    for(const k of Object.keys(after))delta[k]=FieldValue.increment(after[k]-before[k]);
    tx.set(metricRef(storeId),{estabelecimentoId:storeId,nomeEstabelecimento:store.nome,atualizadoEm:now(),...delta},{merge:true});
  }
  const alterarPlanoCardapio=admin(async(a,d)=>{
    const storeId=id(d.estabelecimentoId),action=d.acao,operation=id(d.requestId);
    need(['liberar','suspender'].includes(action),'Ação inválida.');
    const pRef=planRef(storeId),oRef=ref('planosCardapioOperacoes',M.hash(storeId+':'+operation));
    return db.runTransaction(async tx=>{
      const s=(await tx.get(ref('estabelecimentos',storeId))).data(),p=(await tx.get(pRef)).data(),draft=(await tx.get(draftRef(storeId))).data(),previous=(await tx.get(oRef)).data();
      need(s,'Estabelecimento não encontrado.','not-found');
      if(previous){need(previous.acao===action,'Operação já utilizada.','already-exists');return {ok:true}}
      const pub=draft?.slugReservado?publicRef(draft.slugReservado):null,pubSnap=pub?await tx.get(pub):null;
      if(action==='liberar')activeStore(s);
      const venceEm=action==='liberar'?Timestamp.fromMillis(M.nextMonth(M.planActive(p)?p.venceEm.toMillis():Date.now())):(p?.venceEm||Timestamp.now());
      const ativo=action==='liberar';
      tx.set(pRef,{estabelecimentoId:storeId,nomeEstabelecimento:s.nome,ativo,precoCentavos:0,venceEm,atualizadoEm:now(),administradorUid:a.uid,...(ativo?{liberadoEm:now()}:{}),},{merge:true});
      if(pubSnap?.exists&&pubSnap.data().estabelecimentoId===storeId)tx.update(pub,{planoAtivo:ativo,planoVenceEm:venceEm});
      tx.create(oRef,{estabelecimentoId:storeId,acao:action,precoCentavos:0,venceEm,autorUid:a.uid,criadoEm:now()});
      audit(tx,a.uid,ativo?'liberar_plano_cardapio':'suspender_plano_cardapio',storeId);return {ok:true};
    });
  });
  const salvarCardapio=storeOnly(async(a,d)=>{
    const storeId=storeIdOf(a,d),m=checked(()=>M.menu(d.dados)),pub=d.publicar===true,ids=M.mediaIds(m),dr=draftRef(storeId);
    return db.runTransaction(async tx=>{
      const s=(await tx.get(ref('estabelecimentos',storeId))).data(),old=(await tx.get(dr)).data();
      activeStore(s);
      need(Number.isInteger(d.versao)&&d.versao===(old?.versao||0),'O cardápio mudou em outra sessão. Recarregue antes de salvar.','aborted');
      need(!old?.slugReservado||old.slugReservado===m.slug,'O link publicado é permanente.','failed-precondition');
      const pr=publicRef(m.slug),existing=pub?(await tx.get(pr)).data():null;
      if(pub)need(!existing||existing.estabelecimentoId===storeId,'Este link já está em uso. Escolha outro.','already-exists');
      const imgs=ids.length?await tx.getAll(...ids.map(i=>mediaRef(storeId,i))):[];
      const urls=new Map(imgs.map((s,i)=>[ids[i],s.data()?.estado==='pronta'?s.data().url:null]));
      need(ids.every(i=>urls.get(i)),'Uma imagem não pertence a este cardápio ou não está disponível.');
      const versao=(old?.versao||0)+1;
      tx.set(dr,{estabelecimentoId:storeId,nomeEstabelecimento:s.nome,dados:m,versao,publicado:pub||!!old?.publicado,slugReservado:pub?m.slug:old?.slugReservado||'',midiasPublicadas:pub?ids:old?.midiasPublicadas||[],atualizadoEm:now(),...(pub?{publicadoEm:now()}:{}),...(old?{}:{criadoEm:now()})},{merge:true});
      if(pub){const publicDoc={...M.projection(m,urls),...(existing?.avaliacaoTotal?{avaliacaoTotal:existing.avaliacaoTotal,avaliacaoSoma:existing.avaliacaoSoma,avaliacaoMedia:existing.avaliacaoMedia}:{}),estabelecimentoId:storeId,categoriaLoja:String(s.categoriaLoja||'').slice(0,60),cidade:String(s.cidade||'').slice(0,80),publicado:true,producaoAtiva:s.producaoAtiva===true,vitrine:s.producaoAtiva===true&&s.pausadaCobranca!==true,planoAtivo:true,gratuito:true,publicadoEm:now()};tx.set(pr,publicDoc);tx.set(vitrineRef(m.slug),M.vitrineProjection(publicDoc))}
      audit(tx,a.uid,pub?'publicar_cardapio':'salvar_cardapio',storeId);
      return {ok:true,versao,slug:m.slug,publicado:pub||!!old?.publicado};
    });
  });
  const despublicarCardapio=storeOnly(async(a,d)=>{
    const storeId=storeIdOf(a,d),dr=draftRef(storeId);
    return db.runTransaction(async tx=>{
      const draft=(await tx.get(dr)).data();need(draft?.slugReservado,'Nenhum cardápio publicado.','failed-precondition');
      const pr=publicRef(draft.slugReservado),pub=(await tx.get(pr)).data();
      need(pub?.estabelecimentoId===storeId,'Link indisponível.','failed-precondition');
      tx.set(pr,{publicado:false,vitrine:false},{merge:true});tx.set(vitrineRef(draft.slugReservado),{publicado:false,vitrine:false},{merge:true});tx.update(dr,{publicado:false,versao:(draft.versao||0)+1,atualizadoEm:now()});
      audit(tx,a.uid,'despublicar_cardapio',storeId);return {ok:true};
    });
  });
  const enviarFotoCardapio=storeOnly(async(a,d)=>{
    const storeId=storeIdOf(a,d),image=checked(()=>M.imageData(d.base64,d.mime)),imageId=randomUUID(),mr=mediaRef(storeId,imageId),cr=countRef(storeId);
    const path='cardapios/'+storeId+'/'+imageId+'.'+image.ext;
    await db.runTransaction(async tx=>{
      const s=(await tx.get(ref('estabelecimentos',storeId))).data(),count=(await tx.get(cr)).data()?.total||0;
      activeStore(s);need(count<400,'Limite de 400 fotos. Remova imagens não utilizadas.','resource-exhausted');
      const hourRef=ref('cardapioLimites',M.hash('foto:'+storeId+':'+Math.floor(Date.now()/3600000))),hour=(await tx.get(hourRef)).data();
      need((hour?.total||0)<60,'Limite de envios de fotos. Tente mais tarde.','resource-exhausted');
      tx.set(hourRef,{total:FieldValue.increment(1),expiraEm:Timestamp.fromMillis(Date.now()+86400000)},{merge:true});
      tx.set(cr,{total:FieldValue.increment(1)},{merge:true});tx.create(mr,{estado:'enviando',path,criadoEm:now()});
    });
    const file=bucket().file(path);
    try{
      const token=randomUUID();
      await file.save(image.buffer,{resumable:false,metadata:{contentType:image.mime,cacheControl:'public,max-age=3600',metadata:{firebaseStorageDownloadTokens:token}}});
      const endpoint=process.env.GCLOUD_PROJECT==='demo-tocou-chegou'&&process.env.FIREBASE_STORAGE_EMULATOR_HOST?'http://'+process.env.FIREBASE_STORAGE_EMULATOR_HOST:'https://firebasestorage.googleapis.com';
      // Use the token we just generated, not an unauthenticated metadata lookup.
      const url=endpoint+'/v0/b/'+file.bucket.name+'/o/'+encodeURIComponent(path)+'?alt=media&token='+token;
      await mr.update({estado:'pronta',url,bytes:image.buffer.length,atualizadoEm:now()});
      return {id:imageId,url};
    }catch(ex){
      try{await file.delete({ignoreNotFound:true});await db.runTransaction(async tx=>{const ms=await tx.get(mr);if(ms.exists){tx.delete(mr);tx.set(cr,{total:FieldValue.increment(-1)},{merge:true})}})}catch{}
      throw new HttpsError('internal','Não foi possível enviar a foto. Tente novamente.');
    }
  });
  const excluirFotoCardapio=storeOnly(async(a,d)=>{
    const storeId=storeIdOf(a,d),imageId=checked(()=>M.uid(d.id)),mr=mediaRef(storeId,imageId),cr=countRef(storeId);
    const path=await db.runTransaction(async tx=>{
      const m=(await tx.get(mr)).data(),draft=(await tx.get(draftRef(storeId))).data();
      need(m,'Imagem não encontrada.','not-found');
      need(!M.mediaIds(draft?.dados).includes(imageId)&&!(draft?.publicado&&draft.midiasPublicadas?.includes(imageId)),'Remova a imagem do rascunho e da versão publicada antes de excluí-la.','failed-precondition');
      need(m.estado!=='enviando'||Date.now()-(m.criadoEm?.toMillis?.()||0)>300000,'O envio está em andamento.','failed-precondition');
      tx.update(mr,{estado:'excluindo'});return m.path;
    });
    try{await bucket().file(path).delete({ignoreNotFound:true});await db.runTransaction(async tx=>{const m=await tx.get(mr);if(m.exists){tx.delete(mr);tx.set(cr,{total:FieldValue.increment(-1)},{merge:true})}});return {ok:true}}
    catch{throw new HttpsError('internal','Não foi possível excluir a foto. Tente novamente.')}
  });
  const cadastrarClientePublico=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
    const d=request.data||{},slug=checked(()=>M.slug(d.slug));
    need(d.aceite===true,'Confirme a autorização para cadastrar seus dados.');
    if(d.website)return {ok:true}; // basic honeypot; never reveal whether a contact exists
    const c=checked(()=>M.customer(d,1)),pr=publicRef(slug),ip=String(request.rawRequest?.ip||'desconhecido').slice(0,100);
    return db.runTransaction(async tx=>{
      const menu=(await tx.get(pr)).data();
      need(menu?.publicado===true&&menu.cadastroClientes===true,'Cadastro indisponível.','failed-precondition');
      const storeId=menu.estabelecimentoId,store=(await tx.get(ref('estabelecimentos',storeId))).data();
      activeStore(store);
      need(store.producaoAtiva===true,'Loja em ativação — pedidos em breve por aqui.','failed-precondition');
      need(!c.formaPagamento||menu.pagamentos.includes(c.formaPagamento),'Selecione uma forma de pagamento aceita.');
      const ms=Date.now(),hour=Math.floor(ms/3600000),rateRefs=[ref('cardapioLimites',M.hash(storeId+':'+hour)),ref('cardapioLimites',M.hash(storeId+':'+hour+':'+ip))],rates=await tx.getAll(...rateRefs),limits=[80,5];
      const cr=customerRef(storeId,c),exists=await tx.get(cr);
      rates.forEach((r,i)=>need((r.data()?.total||0)<limits[i],'Limite de solicitações. Tente mais tarde.','resource-exhausted'));
      rates.forEach((r,i)=>tx.set(rateRefs[i],{total:FieldValue.increment(1),expiraEm:Timestamp.fromMillis(ms+86400000)},{merge:true}));
      if(!exists.exists){
        const record={...c,estabelecimentoId:storeId,nomeEstabelecimento:store.nome,status:'pendente',origem:'cardapio',aceiteVersao:1,aceiteEm:now(),marketingSolicitado:d.marketing===true,marketingAutorizado:false,criadoEm:now(),atualizadoEm:now()};
        tx.create(cr,record);metric(tx,storeId,store,null,record);
      }
      return {ok:true};
    });
  });
  const salvarClienteCardapio=storeOnly(async(a,d)=>{
    const storeId=storeIdOf(a,d),c=checked(()=>M.customer(d.dados)),status=d.status;
    need(['pendente','confirmado','inativo'].includes(status),'Situação inválida.');
    const cr=d.id?ref('clientesCardapio',id(d.id)):customerRef(storeId,c);
    return db.runTransaction(async tx=>{
      const store=(await tx.get(ref('estabelecimentos',storeId))).data(),old=(await tx.get(cr)).data();
      activeStore(store);
      if(d.id){need(old?.estabelecimentoId===storeId,'Cliente não encontrado.','not-found');need(M.customerId(storeId,c)===cr.id,'Para alterar o contato, exclua o cadastro antigo e crie outro autorizado.','failed-precondition')}
      else {need(!old,'Este contato já está cadastrado.','already-exists');need(d.autorizado===true,'Confirme que o cliente autorizou o cadastro.');}
      if(status==='confirmado'&&old?.status!=='confirmado')need(d.confirmacao===true,'Confirme a titularidade e a autorização informada pelo cliente.');
      const marketingAutorizado=status==='confirmado'&&d.marketing===true;
      if(marketingAutorizado&&!old?.marketingAutorizado)need(d.consentimentoMarketing===true,'Confirme a autorização separada para receber comunicações.');
      const record={...c,estabelecimentoId:storeId,nomeEstabelecimento:store.nome,status,origem:old?.origem||'manual',marketingSolicitado:old?.marketingSolicitado||false,marketingAutorizado,atualizadoEm:now(),...(!old?{aceiteVersao:1,aceiteEm:now(),criadoEm:now()}:{}),...(status==='confirmado'?{confirmadoEm:old?.confirmadoEm||now()}:{}),...(marketingAutorizado?{marketingConfirmadoEm:old?.marketingConfirmadoEm||now()}:{marketingConfirmadoEm:FieldValue.delete()})};
      if(!old){if(!marketingAutorizado)delete record.marketingConfirmadoEm;tx.create(cr,record)}else tx.update(cr,record);
      metric(tx,storeId,store,old,record);audit(tx,a.uid,old?'editar_cliente_cardapio':'criar_cliente_cardapio',cr.id);return {ok:true};
    });
  });
  const excluirClienteCardapio=storeOnly(async(a,d)=>{
    const cr=ref('clientesCardapio',id(d.id)),storeId=storeIdOf(a,d);
    return db.runTransaction(async tx=>{
      const store=(await tx.get(ref('estabelecimentos',storeId))).data(),old=(await tx.get(cr)).data();
      need(old?.estabelecimentoId===storeId&&store,'Cliente não encontrado.','not-found');
      tx.delete(cr);metric(tx,storeId,store,old,null);audit(tx,a.uid,'excluir_cliente_cardapio',cr.id);return {ok:true};
    });
  });
  return {alterarPlanoCardapio,salvarCardapio,despublicarCardapio,enviarFotoCardapio,excluirFotoCardapio,cadastrarClientePublico,salvarClienteCardapio,excluirClienteCardapio};
};
