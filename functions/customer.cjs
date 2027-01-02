const {FieldValue,Timestamp}=require('firebase-admin/firestore');
const {onCall:rawOnCall,HttpsError}=require('firebase-functions/v2/https');
const onCall=require('./observability.cjs').guardedOnCall(rawOnCall);
const D=require('./domain.cjs'),M=require('./menu-domain.cjs');
// Fase cliente: conta, cupons (loja ou ADM define escopo), avaliações e push web.
module.exports=({db,ref,now,need,id,op,audit,auth})=>{
  const checked=fn=>{try{return fn()}catch(e){throw new HttpsError('invalid-argument',e.message)}};
  // Limite por hora (IP e/ou identificador hasheado) nos callables públicos.
  const rateLimit=async(chaves,limites)=>{const hour=Math.floor(Date.now()/3600000),refs=chaves.map(c=>ref('cardapioLimites',M.hash(c+':'+hour)));await db.runTransaction(async tx=>{const snaps=await tx.getAll(...refs);snaps.forEach((s,i)=>need((s.data()?.total||0)<limites[i],'Muitas tentativas. Tente de novo mais tarde.','resource-exhausted'));refs.forEach(r=>tx.set(r,{total:FieldValue.increment(1),expiraEm:Timestamp.fromMillis(Date.now()+86400000)},{merge:true}))})};
  const ipDe=request=>String(request.rawRequest?.ip||'desconhecido').slice(0,100);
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
    await rateLimit(['cupom-ip:'+ipDe(request),'cupom-loja:'+slug+':'+ipDe(request)],[60,30]); // anti-enumeração de cupom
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
    await rateLimit(['avaliacao-ip:'+ipDe(request),'avaliacao-cel:'+M.hash(celular)],[30,10]);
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
      if(menu.publicado!==undefined){const media=Math.round(soma/total*10)/10;tx.update(menuRef,{avaliacaoTotal:total,avaliacaoSoma:soma,avaliacaoMedia:media});tx.set(ref('vitrinePublica',p.slug),{avaliacaoTotal:total,avaliacaoMedia:media},{merge:true})}
    });
    return {ok:true};
  });
  // Conta do cliente: celular único na plataforma, CPF único quando informado,
  // login fácil por celular OU CPF + senha. A credencial no Auth é sempre
  // derivada do celular (hash); e-mail é só contato opcional, nunca login.
  const cpfRef=cpf=>ref('clientesCpf',M.hash('cliente-cpf:'+cpf));
  async function accountByUid(uid){
    if(!uid)return null;
    const s=await ref('clientesConta',uid).get();
    return s.exists?{uid,...s.data()}:null;
  }
  async function findByPhone(celular){
    const reg=(await ref('clientesCelular',celular).get()).data();
    const byReg=await accountByUid(reg?.uid);if(byReg)return byReg;
    for(const variant of D.phoneVariants(celular)){
      const q=await db.collection('clientesConta').where('celular','==',variant).limit(1).get();
      if(!q.empty)return {uid:q.docs[0].id,...q.docs[0].data()};
    }
    return null;
  }
  async function findByCpf(cpf){
    const reg=(await cpfRef(cpf).get()).data();
    const byReg=await accountByUid(reg?.uid);if(byReg)return byReg;
    const q=await db.collection('clientesConta').where('cpf','==',cpf).limit(1).get();
    return q.empty?null:{uid:q.docs[0].id,...q.docs[0].data()};
  }
  // Resolve celular/CPF digitado para a conta, sem devolver dado pessoal.
  // 11 dígitos ambíguos: procura nos dois cadastros; se forem contas
  // diferentes, conflito claro sem revelar de quem são.
  async function resolveIdentifier(raw,tipoEscolhido){
    const parsed=D.parseCustomerIdentifier(raw);
    need(parsed,'Informe seu celular com DDD ou seu CPF completo.');
    const [byPhone,byCpf]=await Promise.all([parsed.celular?findByPhone(parsed.celular):null,parsed.cpf?findByCpf(parsed.cpf):null]);
    need(!(byPhone&&byCpf&&byPhone.uid!==byCpf.uid),'Este celular e este CPF pertencem a contas diferentes. Entre com um deles e confira seu cadastro.','failed-precondition');
    const account=byPhone||byCpf;
    const tipo=byCpf&&!byPhone?'cpf':byPhone?'celular':(tipoEscolhido==='cpf'&&parsed.cpf?'cpf':parsed.ambiguo?'celular':parsed.tipo);
    return {parsed,account,tipo};
  }
  // Garante credencial derivada do celular (migra conta antiga que logava
  // pelo e-mail real ou pelo e-mail com o número, preservando UID e senha)
  // e os registros de unicidade. Devolve só a credencial interna.
  async function ensureLogin(account){
    const celular=D.normalizePhone(account.celular);
    need(celular,'Conta sem celular válido. Fale com a plataforma.','failed-precondition');
    const loginEmail=D.customerLoginEmail(celular);
    if(account.loginEmail!==loginEmail){
      await auth.updateUser(account.uid,{email:loginEmail});
      await db.runTransaction(async tx=>{
        tx.update(ref('clientesConta',account.uid),{loginEmail,celular,atualizadoEm:now()});
        tx.set(ref('acessos',account.uid),{email:loginEmail,atualizadoEm:now()},{merge:true});
      });
    }
    await ref('clientesCelular',celular).set({celular,uid:account.uid,atualizadoEm:now()},{merge:true});
    if(account.cpf&&D.validDocument(account.cpf))await cpfRef(account.cpf).set({uid:account.uid,atualizadoEm:now()},{merge:true});
    return loginEmail;
  }
  // Primeiro passo do login fácil: existe conta? (decisão do Rafael pela
  // facilidade; mitigado com limite por IP e por identificador)
  const verificarAcessoCliente=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
    const d=request.data||{};need(d.website?false:true,'Acesso inválido.');
    const ip=String(request.rawRequest?.ip||'desconhecido').slice(0,100),hour=Math.floor(Date.now()/3600000);
    const refs=[ref('cardapioLimites',M.hash('cliente-acesso:'+hour+':'+ip)),ref('cardapioLimites',M.hash('cliente-acesso-id:'+hour+':'+M.hash(String(d.identificador||'').replace(/\D/g,''))))];
    await db.runTransaction(async tx=>{
      const snaps=await tx.getAll(...refs),limites=[60,20];
      snaps.forEach((s,i)=>need((s.data()?.total||0)<limites[i],'Muitas tentativas. Tente de novo mais tarde.','resource-exhausted'));
      snaps.forEach((s,i)=>tx.set(refs[i],{total:FieldValue.increment(1),expiraEm:Timestamp.fromMillis(Date.now()+86400000)},{merge:true}));
    });
    const {account,tipo}=await resolveIdentifier(d.identificador,d.tipo);
    if(!account)return {ok:true,existe:false,tipo};
    need(account.ativo!==false,'Conta indisponível. Fale com a plataforma.','failed-precondition');
    const loginEmail=await ensureLogin(account);
    return {ok:true,existe:true,tipo,loginEmail};
  });
  const cadastrarContaCliente=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
    const d=request.data||{};need(d.website?false:true,'Cadastro inválido.');
    const nome=D.clean(d.nome,100),email=D.clean(d.email,254).toLowerCase();
    need(nome.split(/\s+/).filter(Boolean).length>=2,'Informe seu nome completo.');
    need(!email||D.emailValid(email),'E-mail inválido.');
    const celular=checked(()=>M.normalizeContact('telefone',d.celular));
    const cpf=d.cpf?D.digits(d.cpf):'';
    need(!cpf||(cpf.length===11&&D.validDocument(cpf)),'CPF inválido.');
    need(D.validPassword(d.senha),'Defina uma senha de 10 a 128 caracteres.');
    need(d.aceite===true,'Confirme o cadastro.');
    // Rate limit transacional por IP e identificadores hasheados (sem
    // gravar celular/CPF no contador): abuso/enumeração sem travar o fluxo
    // legítimo. Concorrência de unicidade segue na reserva transacional.
    await rateLimit(['cadastro-cliente-ip:'+ipDe(request),'cadastro-cliente-cel:'+M.hash(celular),...(cpf?['cadastro-cliente-cpf:'+M.hash(cpf)]:[])],[20,5,...(cpf?[5]:[])]);
    const [byPhone,byCpf]=await Promise.all([findByPhone(celular),cpf?findByCpf(cpf):null]);
    need(!(byPhone&&byCpf&&byPhone.uid!==byCpf.uid),'Este celular e este CPF pertencem a contas diferentes. Entre com um deles e confira seu cadastro.','failed-precondition');
    need(!byPhone&&!byCpf,'Este celular ou CPF já tem conta. Faça login com ele.','already-exists');
    const loginEmail=D.customerLoginEmail(celular),celRef=ref('clientesCelular',celular),docRef=cpf?cpfRef(cpf):null;
    const reserved=[];
    try{
      await db.runTransaction(async tx=>{
        const snaps=await tx.getAll(...[celRef,...(docRef?[docRef]:[])]);
        need(snaps.every(s=>!s.exists||!s.data()?.uid),'Este celular ou CPF já tem conta. Faça login com ele.','already-exists');
        tx.set(celRef,{celular,criadoEm:now()},{merge:true});
        if(docRef)tx.set(docRef,{criadoEm:now()},{merge:true});
      });reserved.push(celRef,...(docRef?[docRef]:[]));
      let user;
      try{user=await auth.createUser({email:loginEmail,password:d.senha,displayName:nome})}
      catch(ex){if(ex.code==='auth/email-already-exists')throw new HttpsError('already-exists','Este celular já tem conta. Faça login.');throw ex}
      try{
        await db.runTransaction(async tx=>{
          tx.create(ref('clientesConta',user.uid),{nome,email:email||'',loginEmail,celular,...(cpf?{cpf}:{}),enderecos:[],favoritos:[],ativo:true,criadoEm:now(),atualizadoEm:now()});
          tx.create(ref('acessos',user.uid),{papel:'cliente',entidadeId:user.uid,nome,email:loginEmail,ativo:true,criadoEm:now(),atualizadoEm:now()});
          tx.update(celRef,{uid:user.uid,atualizadoEm:now()});
          if(docRef)tx.update(docRef,{uid:user.uid,atualizadoEm:now()});
        });
      }catch(ex){try{await auth.deleteUser(user.uid)}catch{};throw ex}
    }catch(ex){for(const r of reserved)try{await r.delete()}catch{};throw ex}
    return {ok:true};
  });
  const salvarPerfilCliente=op(['cliente'],async(a,d)=>{
    const nome=D.clean(d.nome,100);need(nome.length>=2,'Informe seu nome.');
    const enderecos=Array.isArray(d.enderecos)?d.enderecos.slice(0,5).map(e=>({rotulo:D.clean(e.rotulo,35)||'Endereço',texto:D.clean(e.texto,300),numero:D.clean(e.numero,20),complemento:D.clean(e.complemento,120),bairro:D.clean(e.bairro,80),cidade:D.clean(e.cidade,80),uf:D.clean(e.uf,2).toUpperCase(),cep:D.clean(e.cep,12),...(e.lat!=null&&e.lng!=null&&Number.isFinite(Number(e.lat))&&Number.isFinite(Number(e.lng))&&Math.abs(Number(e.lat))<=90&&Math.abs(Number(e.lng))<=180?{lat:Number(e.lat),lng:Number(e.lng)}:{})})).filter(e=>e.texto):[];
    const favoritos=Array.isArray(d.favoritos)?[...new Set(d.favoritos.filter(x=>/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(x)))].slice(0,50):[];
    // CPF opcional no perfil: vincula como login alternativo da mesma conta.
    let cpfUpdate={};
    if(d.cpf!==undefined){
      const cpf=d.cpf?D.digits(d.cpf):'';
      need(!cpf||(cpf.length===11&&D.validDocument(cpf)),'CPF inválido.');
      const atual=(await ref('clientesConta',a.uid).get()).data()||{};
      if(cpf&&cpf!==atual.cpf){
        const dono=await findByCpf(cpf);
        need(!dono||dono.uid===a.uid,'Este CPF já está em outra conta.','already-exists');
        await cpfRef(cpf).set({uid:a.uid,atualizadoEm:now()},{merge:true});
        if(atual.cpf)try{await cpfRef(atual.cpf).delete()}catch{}
      }
      if(!cpf&&atual.cpf)try{await cpfRef(atual.cpf).delete()}catch{}
      cpfUpdate={cpf};
    }
    await ref('clientesConta',a.uid).set({nome,enderecos,favoritos,...cpfUpdate,atualizadoEm:now()},{merge:true});
    return {ok:true};
  });
  // Push web (FCM) / Expo: token guardado por usuário; envio só pelo servidor.
  const registrarPushToken=op(['cliente','estabelecimento','adm','motoboy','motoboy_proprio'],async(a,d)=>{
    const token=D.clean(d.token,500),tipo=['fcm','expo'].includes(d.tipo)?d.tipo:'fcm';
    need(token.length>=20,'Token de notificação inválido.');
    await ref('pushTokens',a.uid).set({token,tipo,papel:a.papel,entidadeId:a.entidadeId||null,atualizadoEm:now()},{merge:true});
    return {ok:true};
  });
  const removerPushToken=op(['cliente','estabelecimento','adm','motoboy','motoboy_proprio','garcom'],async(a)=>{await ref('pushTokens',a.uid).delete();return {ok:true}});
  return {salvarCupom,excluirCupom,validarCupomPublico,avaliarPedidoPublico,verificarAcessoCliente,cadastrarContaCliente,salvarPerfilCliente,registrarPushToken,removerPushToken,findCoupon};
};
