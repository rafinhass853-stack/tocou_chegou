const {FieldValue,Timestamp}=require('firebase-admin/firestore');
const {onCall:rawOnCall,HttpsError}=require('firebase-functions/v2/https');
const onCall=require('./observability.cjs').guardedOnCall(rawOnCall);
const D=require('./domain.cjs'),M=require('./menu-domain.cjs');
// Fase cliente: conta, cupons (loja ou ADM define escopo), avaliações e push web.
module.exports=({db,ref,now,need,id,op,audit,auth})=>{
  const checked=fn=>{try{return fn()}catch(e){throw new HttpsError('invalid-argument',e.message)}};
  const couponRef=(escopo,storeId,codigo)=>ref('cupons',escopo==='plataforma'?'plataforma_'+codigo:storeId+'_'+codigo);
  async function findCoupon(storeId,codigoRaw){
    const codigo=String(codigoRaw||'').trim().toUpperCase().replace(/\s+/g,'');
    need(/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(codigo),'Cupom inválido.');
    for(const r of [couponRef('loja',storeId,codigo),couponRef('plataforma',null,codigo)]){
      const s=await r.get();if(s.exists)return {ref:r,data:s.data()};
    }
    need(false,'Cupom não encontrado para esta loja.','not-found');
  }
  const salvarCupom=op(['estabelecimento','adm'],async(a,d)=>{
    const c=checked(()=>M.coupon(d.cupom||d));
    // Quem cria define o escopo: loja só cria cupom dela; ADM cria plataforma ou de uma loja.
    let storeId=null;
    if(a.papel==='estabelecimento'){need(c.escopo==='loja','Estabelecimento só cria cupom da própria loja.','permission-denied');storeId=a.entidadeId}
    else if(c.escopo==='loja')storeId=id(d.estabelecimentoId);
    if(storeId){const s=(await ref('estabelecimentos',storeId).get()).data();need(s?.ativo===true,'Restaurante indisponível.','permission-denied')}
    const r=couponRef(c.escopo,storeId,c.codigo);
    await db.runTransaction(async tx=>{
      const old=(await tx.get(r)).data();
      tx.set(r,{...c,estabelecimentoId:storeId,usos:old?.usos||0,criadoPorPapel:a.papel,criadoPorUid:a.uid,criadoEm:old?.criadoEm||now(),atualizadoEm:now()},{merge:true});
      audit(tx,a.uid,'salvar_cupom_'+c.escopo,r.id);
    });
    return {ok:true,id:r.id,codigo:c.codigo,escopo:c.escopo};
  });
  const excluirCupom=op(['estabelecimento','adm'],async(a,d)=>{
    const r=ref('cupons',id(d.id));
    await db.runTransaction(async tx=>{
      const c=(await tx.get(r)).data();need(c,'Cupom não encontrado.','not-found');
      need(a.papel==='adm'||c.estabelecimentoId===a.entidadeId,'Cupom não autorizado.','permission-denied');
      tx.update(r,{ativo:false,atualizadoEm:now()});audit(tx,a.uid,'desativar_cupom',r.id);
    });return {ok:true};
  });
  const validarCupomPublico=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
    const d=request.data||{},slug=checked(()=>M.slug(d.slug));
    const menu=(await ref('cardapiosPublicos',slug).get()).data();
    need(menu?.publicado===true,'Cardápio indisponível.','failed-precondition');
    const subtotalCentavos=d.subtotalCentavos;need(Number.isSafeInteger(subtotalCentavos)&&subtotalCentavos>0,'Subtotal inválido.');
    const {data:c}=await findCoupon(menu.estabelecimentoId,d.codigo);
    const descontoCentavos=checked(()=>M.couponDiscount(c,subtotalCentavos));
    return {ok:true,codigo:c.codigo,escopo:c.escopo,descontoCentavos,descricao:c.descricao||''};
  });
  // Avaliação só de pedido entregue, uma por pedido, conferida por id+celular.
  const avaliarPedidoPublico=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
    const d=request.data||{},celular=checked(()=>M.normalizeContact('telefone',d.celular));
    const nota=Number(d.nota),notaEntrega=d.notaEntrega==null?null:Number(d.notaEntrega);
    need(Number.isInteger(nota)&&nota>=1&&nota<=5,'Avalie a loja de 1 a 5 estrelas.');
    need(notaEntrega===null||(Number.isInteger(notaEntrega)&&notaEntrega>=1&&notaEntrega<=5),'Avalie a entrega de 1 a 5 estrelas.');
    const pRef=ref('pedidos',id(d.id)),aRef=ref('avaliacoes',pRef.id);
    await db.runTransaction(async tx=>{
      const p=(await tx.get(pRef)).data();
      need(p&&p.cliente?.celular===celular,'Pedido não encontrado para este celular.','not-found');
      need(p.status==='entregue','Avalie depois que o pedido for entregue.','failed-precondition');
      need(!(await tx.get(aRef)).exists,'Este pedido já foi avaliado.','already-exists');
      const menuRef=ref('cardapiosPublicos',p.slug),menu=(await tx.get(menuRef)).data()||{};
      tx.create(aRef,{pedidoId:pRef.id,estabelecimentoId:p.estabelecimentoId,slug:p.slug,nota,notaEntrega,comentario:D.clean(d.comentario,300),clienteNome:p.cliente.nome,criadoEm:now()});
      tx.update(pRef,{avaliadoEm:now()});
      const total=(menu.avaliacaoTotal||0)+1,soma=(menu.avaliacaoSoma||0)+nota;
      if(menu.publicado!==undefined)tx.update(menuRef,{avaliacaoTotal:total,avaliacaoSoma:soma,avaliacaoMedia:Math.round(soma/total*10)/10});
    });
    return {ok:true};
  });
  // Conta do cliente: celular único na plataforma (login celular+senha), e-mail opcional.
  const cadastrarContaCliente=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
    const d=request.data||{};need(d.website?false:true,'Cadastro inválido.');
    const nome=D.clean(d.nome,100),email=D.clean(d.email,254).toLowerCase();
    need(nome.split(/\s+/).filter(Boolean).length>=2,'Informe seu nome completo.');
    need(!email||D.emailValid(email),'E-mail inválido.');
    const celular=checked(()=>M.normalizeContact('telefone',d.celular));
    need(D.validPassword(d.senha),'Defina uma senha de 10 a 128 caracteres.');
    need(d.aceite===true,'Confirme o cadastro.');
    const digits=celular.replace(/\D/g,''),loginEmail=email||('cliente'+digits+'@tocouchegou.com'),celRef=ref('clientesCelular',digits);
    const existing=await db.collection('clientesConta').where('celular','==',celular).limit(1).get();
    need(existing.empty,'Este celular já tem conta. Faça login com ele.','already-exists');
    let reserved=false;
    try{await db.runTransaction(async tx=>{need(!(await tx.get(celRef)).exists,'Este celular já tem conta. Faça login com ele.','already-exists');tx.create(celRef,{celular,criadoEm:now()});});reserved=true;
    let user;
    try{user=await auth.createUser({email:loginEmail,password:d.senha,displayName:nome})}
    catch(ex){if(ex.code==='auth/email-already-exists')throw new HttpsError('already-exists','Este celular/e-mail já tem conta. Faça login.');throw ex}
    try{
      await db.runTransaction(async tx=>{
        tx.create(ref('clientesConta',user.uid),{nome,email:email||'',loginEmail,celular,enderecos:[],favoritos:[],ativo:true,criadoEm:now(),atualizadoEm:now()});
        tx.create(ref('acessos',user.uid),{papel:'cliente',entidadeId:user.uid,nome,email:loginEmail,ativo:true,criadoEm:now(),atualizadoEm:now()});
        tx.update(celRef,{uid:user.uid,atualizadoEm:now()});
      });
    }catch(ex){try{await auth.deleteUser(user.uid)}catch{};throw ex}
    }catch(ex){if(reserved)try{await celRef.delete()}catch{};throw ex}
    return {ok:true};
  });
  const salvarPerfilCliente=op(['cliente'],async(a,d)=>{
    const nome=D.clean(d.nome,100);need(nome.length>=2,'Informe seu nome.');
    const enderecos=Array.isArray(d.enderecos)?d.enderecos.slice(0,5).map(e=>({rotulo:D.clean(e.rotulo,35)||'Endereço',texto:D.clean(e.texto,300),numero:D.clean(e.numero,20),complemento:D.clean(e.complemento,120),...(Number.isFinite(Number(e.lat))&&e.lat!=null?{lat:Number(e.lat),lng:Number(e.lng)}:{})})).filter(e=>e.texto):[];
    const favoritos=Array.isArray(d.favoritos)?[...new Set(d.favoritos.filter(x=>/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(x)))].slice(0,50):[];
    await ref('clientesConta',a.uid).set({nome,enderecos,favoritos,atualizadoEm:now()},{merge:true});
    return {ok:true};
  });
  // Push web (FCM) / Expo: token guardado por usuário; envio só pelo servidor.
  const registrarPushToken=op(['cliente','estabelecimento','adm','motoboy','motoboy_proprio'],async(a,d)=>{
    const token=D.clean(d.token,500),tipo=['fcm','expo'].includes(d.tipo)?d.tipo:'fcm';
    need(token.length>=20,'Token de notificação inválido.');
    await ref('pushTokens',a.uid).set({token,tipo,papel:a.papel,entidadeId:a.entidadeId||null,atualizadoEm:now()},{merge:true});
    return {ok:true};
  });
  return {salvarCupom,excluirCupom,validarCupomPublico,avaliarPedidoPublico,cadastrarContaCliente,salvarPerfilCliente,registrarPushToken,findCoupon};
};
