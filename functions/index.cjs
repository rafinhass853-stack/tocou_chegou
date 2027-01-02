const {initializeApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getStorage}=require('firebase-admin/storage');
const {getFirestore,FieldValue,Timestamp}=require('firebase-admin/firestore');
const {onCall:rawOnCall,onRequest,HttpsError}=require('firebase-functions/v2/https');
const onCall=require('./observability.cjs').guardedOnCall(rawOnCall);
const {randomBytes,createHash}=require('node:crypto');
const D=require('./domain.cjs');
initializeApp();
const db=getFirestore(), auth=getAuth(), now=()=>FieldValue.serverTimestamp();
const ref=(c,id)=>db.collection(c).doc(id);
const err=(message,code='invalid-argument')=>{throw new HttpsError(code,message)};
const need=(condition,message,code)=>{if(!condition)err(message,code)};
const id=v=>{need(D.validId(v),'Identificador inválido.');return v};
const type=v=>{need(['estabelecimento','motoboy'].includes(v),'Tipo inválido.');return v};
const coll=t=>t==='estabelecimento'?'estabelecimentos':t==='motoboy_proprio'?'motoboysProprios':t==='garcom'?'garcons':'motoboys';
const publicKey=(t,n)=>createHash('sha256').update(t+':'+n).digest('hex');
const audit=(tx,uid,action,target)=>tx.set(db.collection('auditoria').doc(),{uid,acao:action,alvo:target,criadoEm:now()});
// Visão do motoboy: somente o valor líquido dele; nunca total/taxa da plataforma.
const courierView=(tx,rRef,r,status,extra={})=>{if(r.motoboyUid||extra.motoboyUid)tx.set(ref('entregasMotoboy',rRef.id),{estabelecimentoNome:r.estabelecimentoNome||'',cidade:r.cidade||'',coleta:r.coleta||'',destinos:r.destinos||[],detalhesDestinos:r.detalhesDestinos||[],volumesPorDestino:r.volumesPorDestino||null,totalVolumes:r.totalVolumes||r.destinos.length,observacoes:r.observacoes||'',distanciaMetros:r.distanciaMetros||null,repasseCentavos:r.tipo==='propria'?null:(extra.repasseCentavos??r.repasseCentavos??null),propria:r.tipo==='propria',pedidoId:r.pedidoId||null,motoboyUid:extra.motoboyUid||r.motoboyUid,status,criadoEm:r.criadoEm||now(),atualizadoEm:now(),...(extra.comprovacao?{comprovacao:extra.comprovacao}:{})},{merge:true})};
const evento=(tipo,extra={})=>({tipo,em:Timestamp.now(),...extra});
async function role(request,allowed){
  need(request.auth,'Faça login.','unauthenticated');
  const uid=request.auth.uid,s=await ref('acessos',uid).get(),a=s.data();
  need(a?.ativo===true&&allowed.includes(a.papel),'Acesso não autorizado.','permission-denied');
  if(a.loginEmail)need(request.auth.token.email===a.loginEmail,'Credencial de acesso divergente. Procure a administração.','permission-denied');
  if(a.senhaRedefinidaEmSeg!=null)need(Number(request.auth.token.auth_time)>=a.senhaRedefinidaEmSeg,'Entre novamente com sua nova senha.','unauthenticated');
  if(a.papel==='adm')need(request.auth.token.admin===true,'Atualize sua sessão administrativa.','permission-denied');
  else if(a.papel==='cliente'){const entity=(await ref('clientesConta',uid).get()).data();need(entity?.ativo===true,'Conta suspensa.','permission-denied')}
  else {const entity=(await ref(coll(a.papel),a.entidadeId).get()).data();need(entity?.ativo===true,'Cadastro suspenso. Procure a administração.','permission-denied')}
  return {...a,uid};
}
const op=(roles,fn)=>onCall({region:'us-central1',timeoutSeconds:60,maxInstances:20},async r=>fn(await role(r,roles),r.data||{}));
const admin=fn=>op(['adm'],fn);
function normalizedFence(raw){
  if(raw==null)return null;
  const point=p=>{const lat=Number(p?.lat),lng=Number(p?.lng);need(p?.lat!==''&&p?.lng!==''&&p?.lat!=null&&p?.lng!=null&&Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lng)&&Math.abs(lng)<=180,'Coordenadas inválidas.');return {lat,lng}};
  if(Array.isArray(raw)){need(raw.length>=3&&raw.length<=100,'Polígono inválido.');return {tipo:'poligono',pontos:raw.map(point)}}
  if(raw.tipo==='poligono'){need(Array.isArray(raw.pontos)&&raw.pontos.length>=3&&raw.pontos.length<=100,'Polígono inválido.');return {tipo:'poligono',pontos:raw.pontos.map(point)}}
  const raio=Number(raw.raio);need(Number.isFinite(raio)&&raio>=20&&raio<=20000,'Raio deve estar entre 20 e 20.000 metros.');
  return {tipo:'circulo',...point(raw),raio};
}
// legado=true é só para reler cadastro antigo ao definir senha/reativar: o
// telefone da loja (contato, não credencial) e um e-mail de contato inválido
// não travam a operação. Cadastro/edição (salvarCadastro) é sempre estrito e,
// para o motoboy, o telefone é a credencial: inválido bloqueia até corrigir.
function form(t,d,{legado=false}={}){
  const nome=D.clean(d.nome,180),numero=D.digits(t==='motoboy'?d.cpf:d.documento);
  let email=D.clean(d.email,254).toLowerCase();
  need(nome.length>=2,'Informe o nome.');need(D.validDocument(numero,t),'CPF/CNPJ inválido.');
  if(email&&!D.emailValid(email)){need(legado,'E-mail de contato inválido.');email=''}
  const celularNorm=D.normalizePhone(d.celular);
  need(celularNorm||(legado&&t==='estabelecimento'&&D.digits(d.celular).length>=10),t==='motoboy'?'Informe o telefone brasileiro com DDD do motoboy — é o login dele no app.':'Informe um telefone brasileiro com DDD.');
  const celular=celularNorm||D.digits(d.celular);
  if(t==='estabelecimento'){
    const endereco=D.clean(d.endereco,350),responsavel=D.clean(d.responsavel),cidade=D.clean(d.cidade,100);
    need(endereco&&responsavel&&cidade,'Informe endereço, cidade e responsável.');
    const slug=D.slug(d.slug||d.slugManual||nome).slice(0,64);need(slug.length>=3,'Slug precisa de 3 a 64 caracteres.');
    return {nome,documento:numero,documentoNorm:numero,email,celular,celularNorm:celularNorm||'',endereco,responsavel,cidade,slug,cerca:normalizedFence(d.cerca),...(typeof d.producaoAtiva==='boolean'?{producaoAtiva:d.producaoAtiva}:{})};
  }
  const cnh=D.clean(d.cnh,30),cnhCategoria=D.clean(d.cnhCategoria,10).toUpperCase(),cnhValidade=D.clean(d.cnhValidade,10),placa=D.normalizePlate(D.clean(d.placa,10));
  need(/^\d{4}-\d{2}-\d{2}$/.test(cnhValidade)&&!Number.isNaN(Date.parse(cnhValidade))&&new Date(cnhValidade+'T23:59:59-03:00')>new Date(),'Informe validade da CNH vigente (AAAA-MM-DD).');
  need(cnh&&cnhCategoria.includes('A')&&D.validPlate(placa),'Confira CNH, categoria e placa (Mercosul ABC1D23 ou antiga ABC1234).');
  need(d.elegibilidadeVerificada===true,'Confirme que a documentação e a elegibilidade do adulto foram verificadas.');
  const pix=D.clean(d.pix,160);need(pix.length>=3,'Informe a chave Pix para repasse.');
  return {nome,cpf:numero,documentoNorm:numero,email,celular,celularNorm:celular,cnh,cnhCategoria,cnhValidade,placa,modelo:D.clean(d.modelo,80),pix,elegibilidadeVerificada:true,testeSemAnexos:d.testeSemAnexos===true&&D.testBypassAllowed()};
}
// Exceção de teste (só ADM marca no cadastro): libera acesso sem os 4 anexos.
// Regra geral de produção continua exigindo foto, CNH, endereço e documento do veículo.
const anexosOk=e=>(e?.testeSemAnexos===true&&D.testBypassAllowed())||['fotoPerfil','habilitacao','comprovanteEndereco','documentoVeiculo'].every(k=>e?.anexos?.[k]?.estado==='recebido');
// Login do motoboy é o telefone, único entre motoboys da plataforma e
// motoboys próprios de loja (mesmo PWA /motoboy). Loja/cliente podem ter o
// mesmo telefone: não são credencial de motoboy. A reserva em
// identificadores fecha a corrida; as consultas por variantes acham o
// cadastro legado gravado sem o 55.
const courierPapel=collName=>collName==='motoboysProprios'?'motoboy_proprio':'motoboy';
async function courierPhoneOwners(phone,exclude){
  const owners=new Map();
  for(const collName of ['motoboys','motoboysProprios']){
    const snaps=await Promise.all([
      db.collection(collName).where('celularNorm','==',phone).limit(5).get(),
      db.collection(collName).where('celular','in',D.phoneVariants(phone)).limit(5).get(),
    ]);
    for(const snap of snaps)for(const doc of snap.docs){
      if(exclude&&exclude.coll===collName&&exclude.id===doc.id)continue;
      const data=doc.data();
      if(D.normalizePhone(data.celularNorm||data.celular)===phone)owners.set(collName+'/'+doc.id,{coll:collName,id:doc.id,data});
    }
  }
  return [...owners.values()];
}
async function assertCourierPhoneFree(phone,exclude){
  need(!(await courierPhoneOwners(phone,exclude)).length,'Este telefone já é o login de outro motoboy. Confira o número ou revise o cadastro existente.','already-exists');
}
// Troca o e-mail da conta Auth existente pelo derivado do telefone,
// preservando UID e senha (histórico, entregas e repasses intactos). Não
// devolve nem expõe o e-mail anterior. Se o derivado já for de outra conta,
// para sem tocar em nada.
async function migrateCourierLogin(collName,entityId,opts={}){
  const eRef=ref(collName,entityId),e=(await eRef.get()).data();
  need(e?.authUid,'Motoboy sem acesso vinculado.','failed-precondition');
  const phone=D.normalizePhone(opts.phone||e.celularNorm||e.celular);
  need(phone,'Telefone do motoboy inválido. Corrija o cadastro antes de habilitar o login.','failed-precondition');
  const login=D.courierLoginEmail(phone),papel=courierPapel(collName);
  const access=(await ref('acessos',e.authUid).get()).data();
  need(access&&access.entidadeId===entityId&&access.papel===papel,'Vínculo de acesso precisa de revisão.','failed-precondition');
  await assertCourierPhoneFree(phone,{coll:collName,id:entityId});
  let account;
  try{account=await auth.getUser(e.authUid)}catch(ex){if(ex.code==='auth/user-not-found')err('Conta vinculada não encontrada. Revise o vínculo no Firebase.','failed-precondition');throw ex}
  need(account.customClaims?.admin!==true&&!account.disabled,'Conta protegida ou desativada no Firebase; revise o vínculo.','failed-precondition');
  if(account.email!==login){
    try{const other=await auth.getUserByEmail(login);need(other.uid===e.authUid,'Este telefone já pertence a outra conta de acesso. Revise no Firebase.','already-exists')}
    catch(ex){if(ex.code!=='auth/user-not-found')throw ex}
    await auth.updateUser(e.authUid,{email:login,emailVerified:false});
  }
  const contactEmail=Object.hasOwn(opts,'contactEmail')?opts.contactEmail:(e.email||'');
  await db.runTransaction(async tx=>{
    const current=(await tx.get(eRef)).data();
    need(current?.authUid===e.authUid,'Cadastro mudou; revise e tente novamente.','aborted');
    const key=ref('identificadores',publicKey('motoboy-telefone',phone)),keySnap=await tx.get(key);
    need(!keySnap.exists||keySnap.data().entidadeId===entityId,'Este telefone já é o login de outro motoboy.','already-exists');
    tx.set(key,{entidadeId:entityId,tipo:papel});
    tx.update(eRef,{celular:phone,celularNorm:phone,acessoLogin:'telefone',atualizadoEm:now()});
    tx.update(ref('acessos',e.authUid),{loginEmail:login,email:contactEmail,nome:opts.nome||current.nome||access.nome,atualizadoEm:now()});
    audit(tx,e.authUid,'migrar_login_telefone',entityId);
  });
  return {ok:true};
}
async function assertNoDuplicateCadastro(t,entityId,data){
  const queries=[db.collection(coll(t)).where('documentoNorm','==',data.documentoNorm).limit(2).get(),db.collection(coll(t)).where('documento','==',data.documentoNorm).limit(2).get()];
  if(t==='motoboy')queries.push(db.collection(coll(t)).where('cpf','==',data.documentoNorm).limit(2).get());
  if(t==='estabelecimento')queries.push(db.collection(coll(t)).where('slug','==',data.slug).limit(2).get());
  const snaps=await Promise.all(queries);
  need(!snaps.some(snap=>snap.docs.some(x=>x.id!==entityId)),t==='estabelecimento'?'Documento ou slug já cadastrado.':'Documento já cadastrado.','already-exists');
}
async function provision(actor,t,entityId){
  need(t==='motoboy','Para estabelecimentos, utilize Definir senha.','failed-precondition');
  const eRef=ref(coll(t),entityId),s=await eRef.get(),e=s.data();
  need(e&&e.ativo!==false,'Cadastro inexistente ou suspenso.','failed-precondition');
  if(t==='motoboy')need(anexosOk(e),'Anexe foto, habilitação, comprovante de endereço e documento do veículo antes de emitir o acesso.','failed-precondition');
  need(!operacaoAtiva(e),'Outra alteração de acesso está em andamento.','aborted');
  const data=form(t,e,{legado:true}),login=D.courierLoginEmail(data.celular);
  await assertCourierPhoneFree(data.celular,{coll:coll(t),id:entityId});
  // Deterministic server UID makes retry after a partial Auth operation safe.
  const uid=e.authUid||'tc_'+entityId;
  let account;
  try {account=await auth.getUser(uid)} catch(ex){if(ex.code!=='auth/user-not-found')throw ex}
  if(account){
    need(account.email===login||account.email===data.email,'Acesso existente diverge do cadastro. Solicite revisão.','failed-precondition');
    if(account.email!==login)await auth.updateUser(uid,{email:login,emailVerified:false});
  } else {
    try {account=await auth.createUser({uid,email:login,password:randomBytes(32).toString('base64url'),displayName:data.nome});}
    catch(ex){if(ex.code==='auth/email-already-exists')err('Este telefone já pertence a outra conta de acesso. Revise o cadastro no Firebase.','already-exists');throw ex}
  }
  await db.runTransaction(async tx=>{
    const current=(await tx.get(eRef)).data();
    need(current&&current.ativo!==false&&!operacaoAtiva(current)&&D.normalizePhone(current.celularNorm||current.celular)===data.celular&&(!current.authUid||current.authUid===uid),'Cadastro mudou; revise e tente novamente.','failed-precondition');
    const aRef=ref('acessos',uid),previous=(await tx.get(aRef)).data();
    need(!previous||(previous.entidadeId===entityId&&previous.papel===t),'Vínculo de acesso conflitante.','failed-precondition');
    tx.set(ref('identificadores',publicKey('motoboy-telefone',data.celular)),{entidadeId:entityId,tipo:t});
    tx.set(aRef,{papel:t,entidadeId:entityId,nome:data.nome,email:data.email,loginEmail:login,ativo:true,atualizadoEm:now()},{merge:true});
    tx.update(eRef,{authUid:uid,acessoStatus:'ativo',acessoLogin:'telefone',celular:data.celular,celularNorm:data.celular,senhaPainel:FieldValue.delete(),atualizadoEm:now()});
    audit(tx,actor.uid,'provisionar_acesso',entityId);
  });
  // Never store the invitation URL in Firestore or logs. The ADMIN shares it privately.
  const invite=await auth.generatePasswordResetLink(login);
  return {id:entityId,invite};
}
const operacaoAtiva=e=>Number(e?.acessoOperacao?.ateMs)>Date.now();
function checkPassword(password,document){
  need(D.validPassword(password),'Defina uma senha de 10 a 128 caracteres, sem caracteres de controle.');
  need(password!==document,'Não utilize o CPF/CNPJ como senha.');
}
// Firebase Auth stores password hashes. Only the admin-supplied new value is used,
// never stored in Firestore, returned by a callable, or intentionally logged.
async function setPassword(actor,t,entityId,password){
  const eRef=ref(coll(t),entityId),initial=(await eRef.get()).data();
  need(initial&&initial.ativo!==false,'Cadastro inexistente ou suspenso.','failed-precondition');
  if(t==='motoboy')need(anexosOk(initial),'Anexe foto, habilitação, comprovante de endereço e documento do veículo antes de definir o acesso.','failed-precondition');
  const data=form(t,{...initial,documento:initial.documento||initial.documentoNorm||initial.cpf,cpf:initial.cpf||initial.documentoNorm},{legado:true});
  checkPassword(password,data.documentoNorm);
  if(t==='motoboy')need(password!==data.celular&&password!==data.celular.slice(2),'Não utilize o telefone como senha.');
  const login=t==='estabelecimento'?D.loginEmail(data.documentoNorm):D.courierLoginEmail(data.celular);
  if(t==='motoboy')await assertCourierPhoneFree(data.celular,{coll:coll(t),id:entityId});
  // Move a legacy store from email to a separate document account. Updating
  // the old Auth email would generate a recovery link to the former address.
  const migrating=t==='estabelecimento'&&!!initial.authUid&&initial.acessoLogin!=='documento';
  const uid=t==='estabelecimento'&&(!initial.authUid||migrating)?'tc_doc_'+createHash('sha256').update(entityId).digest('hex'):initial.authUid||'tc_'+entityId;
  const oldRef=migrating?ref('acessos',initial.authUid):null,aRef=ref('acessos',uid),lock=randomBytes(16).toString('hex');
  await assertNoDuplicateCadastro(t,entityId,data);
  await db.runTransaction(async tx=>{
    const current=(await tx.get(eRef)).data(),a=(await tx.get(aRef)).data(),oldAccess=oldRef?(await tx.get(oldRef)).data():a;
    const key=ref('identificadores',publicKey(t,data.documentoNorm)),keySnap=await tx.get(key);
    const phoneKey=t==='motoboy'?ref('identificadores',publicKey('motoboy-telefone',data.celular)):null,phoneSnap=phoneKey?await tx.get(phoneKey):null;
    need(!phoneSnap?.exists||phoneSnap.data().entidadeId===entityId,'Este telefone já é o login de outro motoboy.','already-exists');
    if(phoneKey)tx.set(phoneKey,{entidadeId:entityId,tipo:t});
    need(current&&current.ativo!==false&&!operacaoAtiva(current)&&current.authUid===initial.authUid&&D.digits(current.documentoNorm||current.documento||current.cpf)===data.documentoNorm,'Cadastro mudou ou acesso em alteração. Tente novamente.','aborted');
    need(!a||(a.entidadeId===entityId&&a.papel===t),'Vínculo de acesso conflitante.','failed-precondition');
    if(initial.authUid)need(oldAccess&&oldAccess.entidadeId===entityId&&oldAccess.papel===t,'Vínculo existente precisa de revisão.','failed-precondition');
    need(!keySnap.exists||keySnap.data().entidadeId===entityId,'Documento já cadastrado.','already-exists');
    tx.set(key,{entidadeId:entityId,tipo:t});
    tx.update(eRef,{acessoOperacao:{id:lock,ateMs:Date.now()+120000}});
  });
  try {
    if(migrating){
      try{const oldUser=await auth.getUser(initial.authUid);need(oldUser.customClaims?.admin!==true,'A conta anterior é administrativa. Revise o vínculo.','failed-precondition')}
      catch(ex){if(ex.code!=='auth/user-not-found')throw ex}
    }
    let account;
    try {account=await auth.getUser(uid)}catch(ex){if(ex.code!=='auth/user-not-found')throw ex}
    if(account){
      need(account.customClaims?.admin!==true&&!account.disabled,'Conta protegida ou desativada no Firebase; revise o vínculo.','failed-precondition');
      need((initial.authUid&&!migrating)||account.email===login,'Conta conflitante. Revise o vínculo no Firebase.','failed-precondition');
      if(account.email!==login){
        try{const other=await auth.getUserByEmail(login);need(other.uid===uid,'Este login já pertence a outra conta de acesso. Revise no Firebase.','already-exists')}
        catch(ex){if(ex.code!=='auth/user-not-found')throw ex}
      }
      await auth.updateUser(uid,{email:login,emailVerified:false,password,displayName:data.nome});
    } else {
      need(!initial.authUid||migrating,'Conta vinculada não encontrada. Revise o vínculo no Firebase.','failed-precondition');
      await auth.createUser({uid,email:login,password,displayName:data.nome});
    }
    await auth.revokeRefreshTokens(uid);
    const minSession=Math.floor(Date.now()/1000);
    await db.runTransaction(async tx=>{
      const current=(await tx.get(eRef)).data(),a=(await tx.get(aRef)).data(),prior=oldRef?(await tx.get(oldRef)).data():null;
      need(current?.acessoOperacao?.id===lock&&current.ativo!==false&&(!a||(a.entidadeId===entityId&&a.papel===t))&&(!oldRef||(prior?.entidadeId===entityId&&prior?.papel===t)),'Cadastro mudou; revise e tente novamente.','aborted');
      tx.set(aRef,{papel:t,entidadeId:entityId,nome:data.nome,email:data.email,loginEmail:login,ativo:true,senhaRedefinidaEmSeg:minSession,atualizadoEm:now()},{merge:true});
      if(oldRef)tx.update(oldRef,{ativo:false,migradoParaUid:uid,atualizadoEm:now()});
      tx.update(eRef,{authUid:uid,acessoStatus:'ativo',acessoLogin:t==='estabelecimento'?'documento':'telefone',documentoNorm:data.documentoNorm,...(t==='motoboy'?{celular:data.celular,celularNorm:data.celular}:{}),senhaDefinidaEm:now(),senhaPainel:FieldValue.delete(),acessoOperacao:FieldValue.delete(),atualizadoEm:now()});
      audit(tx,actor.uid,migrating?'migrar_login_documento':t==='motoboy'&&initial.authUid&&initial.acessoLogin!=='telefone'?'migrar_login_telefone':initial.authUid?'redefinir_senha':'criar_acesso',entityId);
    });
    if(migrating){
      try{await auth.updateUser(initial.authUid,{disabled:true});await auth.revokeRefreshTokens(initial.authUid)}
      catch(ex){if(ex.code!=='auth/user-not-found')return {id:entityId,ok:true,mensagem:'Novo login configurado e acesso antigo bloqueado no portal. Confira a desativação da conta antiga no Firebase Authentication.'}}
    }
    return {id:entityId,ok:true,mensagem:'Senha definida. Compartilhe a nova credencial somente com o titular.'};
  } catch(ex){
    if(ex instanceof HttpsError)throw ex;
    if(ex.code==='auth/email-already-exists'||ex.code==='auth/uid-already-exists')err('Conta de acesso já existente ou conflitante. Revise no Firebase antes de tentar novamente.','already-exists');
    if(ex.code==='auth/invalid-password'||ex.code==='auth/password-does-not-meet-requirements')err('A senha não atende aos requisitos de autenticação. Escolha outra senha.');
    err('Não foi possível concluir a alteração de acesso. Revise e tente novamente.','internal');
  } finally {
    // If any external Auth call fails, retain the saved registration and release
    // only this operation's reservation. A retry uses the same deterministic UID.
    await db.runTransaction(async tx=>{
      const current=(await tx.get(eRef)).data();
      if(current?.acessoOperacao?.id===lock)tx.update(eRef,{acessoOperacao:FieldValue.delete()});
    });
  }
}
exports.definirSenha=admin((a,d)=>setPassword(a,type(d.tipo),id(d.id),d.senha));
exports.salvarCadastro=admin(async (a,d)=>{
  const t=type(d.tipo),data=form(t,d.dados||{}),eRef=d.id?ref(coll(t),id(d.id)):db.collection(coll(t)).doc();
  if(d.senha!==undefined&&d.senha!==''){checkPassword(d.senha,data.documentoNorm);if(t==='motoboy')need(d.senha!==data.celular&&d.senha!==data.celular.slice(2),'Não utilize o telefone como senha.')}
  if(t==='motoboy')await assertCourierPhoneFree(data.celular,{coll:coll(t),id:eRef.id});
  const before=d.id?(await eRef.get()).data():null;
  // Legacy records lack documentoNorm; compare canonical values during transition.
  await assertNoDuplicateCadastro(t,eRef.id,data);
  await db.runTransaction(async tx=>{
    const old=(await tx.get(eRef)).data();
    if(d.id)need(old,'Cadastro não encontrado.','not-found');
    need(!operacaoAtiva(old),'Outra alteração de acesso está em andamento.','aborted');
    // Documento vinculado não muda; telefone do motoboy pode mudar (é o login
    // e a conta Auth acompanha abaixo, mesmo UID/senha) e e-mail é só contato.
    if(old?.authUid)need(D.digits(old.documentoNorm||old.documento||old.cpf)===data.documentoNorm,'Documento vinculado ao acesso exige revisão administrativa específica.','failed-precondition');
    const key=ref('identificadores',publicKey(t,data.documentoNorm)),keySnap=await tx.get(key);
    need(!keySnap.exists||keySnap.data().entidadeId===eRef.id,'Documento já cadastrado.','already-exists');
    const slugKey=t==='estabelecimento'?ref('identificadores',publicKey('slug',data.slug)):null;
    const draft=t==='estabelecimento'&&old?(await tx.get(ref('cardapios',eRef.id))).data():null;
    if(slugKey){const k=await tx.get(slugKey);need(!k.exists||k.data().entidadeId===eRef.id,'Slug já utilizado.','already-exists')}
    const phoneKey=t==='motoboy'?ref('identificadores',publicKey('motoboy-telefone',data.celular)):null;
    const phoneSnap=phoneKey?await tx.get(phoneKey):null;
    need(!phoneSnap?.exists||phoneSnap.data().entidadeId===eRef.id,'Este telefone já é o login de outro motoboy.','already-exists');
    const oldPhone=t==='motoboy'?D.normalizePhone(old?.celularNorm||old?.celular):null;
    const oldPhoneKey=oldPhone&&oldPhone!==data.celular?ref('identificadores',publicKey('motoboy-telefone',oldPhone)):null;
    const oldPhoneSnap=oldPhoneKey?await tx.get(oldPhoneKey):null;
    tx.set(key,{entidadeId:eRef.id,tipo:t});
    if(phoneKey)tx.set(phoneKey,{entidadeId:eRef.id,tipo:t});
    if(oldPhoneSnap?.exists&&oldPhoneSnap.data().entidadeId===eRef.id)tx.delete(oldPhoneKey);
    if(slugKey)tx.set(slugKey,{entidadeId:eRef.id,tipo:'slug'});
    if(old?.documentoNorm&&old.documentoNorm!==data.documentoNorm)tx.delete(ref('identificadores',publicKey(t,old.documentoNorm)));
    if(old?.slug&&old.slug!==data.slug)tx.delete(ref('identificadores',publicKey('slug',old.slug)));
    const fixed={...data,atualizadoEm:now(),senhaPainel:FieldValue.delete()};
    if(old)tx.update(eRef,fixed);
    else {
      delete fixed.senhaPainel;
      tx.create(eRef,{...fixed,ativo:true,acessoStatus:'pendente',criadoEm:now(),...(t==='estabelecimento'?{saldoCentavos:0,financeiroRevisado:true,producaoAtiva:fixed.producaoAtiva===true}:{} )});
    }
    if(t==='estabelecimento'&&old&&typeof data.producaoAtiva==='boolean'&&draft?.slugReservado){tx.set(ref('cardapiosPublicos',draft.slugReservado),{producaoAtiva:data.producaoAtiva,vitrine:data.producaoAtiva&&old.ativo===true&&old.pausadaCobranca!==true},{merge:true});tx.set(ref('vitrinePublica',draft.slugReservado),{producaoAtiva:data.producaoAtiva,vitrine:data.producaoAtiva&&old.ativo===true&&old.pausadaCobranca!==true},{merge:true})}
    if(old?.authUid)tx.update(ref('acessos',old.authUid),{nome:data.nome,email:data.email,atualizadoEm:now()});
    audit(tx,a.uid,old?'editar_cadastro':'criar_cadastro',eRef.id);
  });
  if(d.senha!==undefined&&d.senha!==''){
    try{return await setPassword(a,t,eRef.id,d.senha)}
    catch(ex){return {id:eRef.id,pendente:true,mensagem:ex instanceof HttpsError?ex.message:'Cadastro salvo; não foi possível definir a senha. Tente novamente.'}}
  }
  if(d.convidar){
    try {return await provision(a,t,eRef.id)}
    catch(ex){return {id:eRef.id,pendente:true,mensagem:ex instanceof HttpsError?ex.message:'Cadastro salvo; a emissão do convite falhou. Tente novamente na lista.'}}
  }
  // Telefone novo (ou conta antiga por e-mail): migra o login preservando
  // UID/senha. Se falhar aqui, o primeiro acesso pelo telefone conclui a
  // migração (prepararLoginMotoboy) — o cadastro já está salvo e espelhado.
  if(t==='motoboy'&&before?.authUid&&(before.acessoLogin!=='telefone'||D.normalizePhone(before.celularNorm||before.celular)!==data.celular)){
    try{await migrateCourierLogin(coll(t),eRef.id,{phone:data.celular,contactEmail:data.email,nome:data.nome})}
    catch{return {id:eRef.id,pendente:true,mensagem:'Cadastro salvo. O login pelo telefone será concluído no primeiro acesso do motoboy; se ele não entrar, defina uma nova senha na lista.'}}
  }
  return {id:eRef.id};
});
// Minha loja: o restaurante edita os próprios dados/endereço e reposiciona o
// ícone (cerca). Documento (login), slug e produção continuam só do ADM;
// ADM na visão da loja edita a loja indicada. Nome/cidade espelham na
// vitrine/cardápio público quando já publicados.
exports.salvarMinhaLoja=op(['adm','estabelecimento'],async(a,d)=>{
  const storeId=a.papel==='adm'?id(d.estabelecimentoId):a.entidadeId;
  const eRef=ref('estabelecimentos',storeId);
  await db.runTransaction(async tx=>{
    const old=(await tx.get(eRef)).data();need(old,'Estabelecimento não encontrado.','not-found');
    need(!operacaoAtiva(old),'Outra alteração de acesso está em andamento.','aborted');
    const data=form('estabelecimento',{nome:d.nome,documento:old.documentoNorm||old.documento||old.cpf,email:d.email,celular:d.celular,endereco:d.endereco,responsavel:d.responsavel,cidade:d.cidade,slug:old.slug||old.nome,cerca:d.cerca===undefined?old.cerca??null:d.cerca});
    const draft=(await tx.get(ref('cardapios',storeId))).data();
    tx.update(eRef,{nome:data.nome,email:data.email,celular:data.celular,celularNorm:data.celularNorm,endereco:data.endereco,responsavel:data.responsavel,cidade:data.cidade,cerca:data.cerca,atualizadoEm:now()});
    if(draft?.slugReservado){tx.set(ref('cardapiosPublicos',draft.slugReservado),{cidade:data.cidade},{merge:true});tx.set(ref('vitrinePublica',draft.slugReservado),{cidade:data.cidade},{merge:true})}
    if(old.authUid)tx.update(ref('acessos',old.authUid),{nome:data.nome,email:data.email,atualizadoEm:now()});
    audit(tx,a.uid,'editar_minha_loja',storeId);
  });
  return {ok:true};
});
exports.emitirConvite=admin((a,d)=>provision(a,type(d.tipo),id(d.id)));
// Primeiro acesso do motoboy antigo (conta por e-mail real): o app chama
// isto só depois que o login derivado falha, e tenta de novo com a mesma
// senha. A resposta é sempre {ok:true} — não enumera contas, não devolve
// e-mail de ninguém e não concede acesso (a senha continua sendo exigida
// pelo Firebase Auth). Telefone duplicado entre cadastros, cadastro sem
// acesso ou telefone inválido: nada acontece e o login falha genérico até
// o ADM/loja corrigir o cadastro e definir a senha.
exports.prepararLoginMotoboy=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
  try{
    const phone=D.normalizePhone(request.data?.telefone);
    if(!phone)return {ok:true};
    // Sem autenticação: limita por IP e por telefone (hash) p/ não virar
    // oráculo de enumeração nem disparar migração em massa. Resposta genérica.
    const ip=String(request.rawRequest?.ip||'desconhecido').slice(0,100),hour=Math.floor(Date.now()/3600000);
    const refs=[ref('cardapioLimites',publicKey('preparar-login-ip',hour+':'+ip)),ref('cardapioLimites',publicKey('preparar-login-tel',hour+':'+phone))];
    const estourou=await db.runTransaction(async tx=>{const snaps=await tx.getAll(...refs),limites=[30,10];if(snaps.some((s,i)=>(s.data()?.total||0)>=limites[i]))return true;refs.forEach(r=>tx.set(r,{total:FieldValue.increment(1),expiraEm:Timestamp.fromMillis(Date.now()+86400000)},{merge:true}));return false});
    if(estourou)return {ok:true};
    const owners=await courierPhoneOwners(phone);
    if(owners.length!==1)return {ok:true};
    const owner=owners[0];
    if(!owner.data.authUid||owner.data.ativo===false)return {ok:true};
    if(owner.data.acessoLogin==='telefone'&&owner.data.celularNorm===phone)return {ok:true};
    await migrateCourierLogin(owner.coll,owner.id,{phone});
  }catch{/* resposta genérica sempre */}
  return {ok:true};
});
exports.alterarAtivo=admin(async(a,d)=>{
  const t=type(d.tipo),entityId=id(d.id),eRef=ref(coll(t),entityId);
  need(typeof d.ativo==='boolean','Status inválido.');
  let authUid=null;
  await db.runTransaction(async tx=>{
    const e=(await tx.get(eRef)).data();need(e,'Cadastro não encontrado.','not-found');authUid=e.authUid||null;
    need(!operacaoAtiva(e),'Outra alteração de acesso está em andamento.','aborted');
    if(d.ativo&&t==='motoboy')form(t,e,{legado:true});
    const ar=e.authUid?ref('acessos',e.authUid):null,as=ar?await tx.get(ar):null;
    const draft=t==='estabelecimento'?(await tx.get(ref('cardapios',entityId))).data():null;
    tx.update(eRef,{ativo:d.ativo,atualizadoEm:now()});
    if(draft?.slugReservado){tx.set(ref('cardapiosPublicos',draft.slugReservado),{producaoAtiva:e.producaoAtiva===true,vitrine:d.ativo===true&&e.producaoAtiva===true&&e.pausadaCobranca!==true},{merge:true});tx.set(ref('vitrinePublica',draft.slugReservado),{producaoAtiva:e.producaoAtiva===true,vitrine:d.ativo===true&&e.producaoAtiva===true&&e.pausadaCobranca!==true},{merge:true})}
    if(as?.exists)tx.update(ar,{ativo:d.ativo,atualizadoEm:now()});
    if(t==='motoboy'&&e.authUid&&!d.ativo)tx.delete(ref('presencas',e.authUid));
    audit(tx,a.uid,d.ativo?'reativar':'suspender',entityId);
  });
  if(!d.ativo&&authUid)await auth.revokeRefreshTokens(authUid).catch(()=>{});
  return {ok:true};
});
// Interruptor de produção da loja (ADM): inativa = fora da vitrine e sem pedido.
// Campo ausente conta como inativa, então lojas antigas nascem fora do ar.
exports.alterarProducaoLoja=admin(async(a,d)=>{
  const entityId=id(d.id),eRef=ref('estabelecimentos',entityId);
  need(typeof d.ativo==='boolean','Status inválido.');
  await db.runTransaction(async tx=>{
    const e=(await tx.get(eRef)).data();need(e,'Estabelecimento não encontrado.','not-found');
    const draft=(await tx.get(ref('cardapios',entityId))).data();
    tx.update(eRef,{producaoAtiva:d.ativo,atualizadoEm:now()});
    if(draft?.slugReservado){tx.set(ref('cardapiosPublicos',draft.slugReservado),{producaoAtiva:d.ativo,vitrine:d.ativo&&e.ativo===true&&e.pausadaCobranca!==true},{merge:true});tx.set(ref('vitrinePublica',draft.slugReservado),{producaoAtiva:d.ativo,vitrine:d.ativo&&e.ativo===true&&e.pausadaCobranca!==true},{merge:true})}
    audit(tx,a.uid,d.ativo?'ativar_producao_loja':'inativar_producao_loja',entityId);
  });return {ok:true,producaoAtiva:d.ativo};
});
async function readRates(tx){const r=ref('config','tarifasV2'),s=tx?await tx.get(r):await r.get();return {...D.defaultRates,...(s.exists?s.data():{})}}
exports.salvarTarifas=admin(async(a,d)=>{
  const r=Object.fromEntries(Object.keys(D.defaultRates).map(k=>[k,d[k]]));need(D.ratesValid(r),'Tarifas inválidas.');
  await db.runTransaction(async tx=>{tx.set(ref('config','tarifasV2'),{...r,atualizadoEm:now()});audit(tx,a.uid,'alterar_tarifas','tarifasV2')});return {ok:true};
});
// Crédito manual/recarga de saldo removidos: tudo pelo Mercado Pago.
// Endpoints mantidos como stub p/ deploy não-interativo não travar ao
// excluir função; histórico e saldo legado permanecem intactos/legíveis.
exports.creditar=admin(async()=>{need(false,'Crédito manual removido. Use o Mercado Pago da loja.','failed-precondition')});
exports.conciliarZero=admin(async()=>{need(false,'Conciliação de saldo removida. O saldo antigo permanece somente como histórico.','failed-precondition')});
async function routeMeters(origin,stops){
  const key=process.env.ROUTES_API_KEY;
  if(!key)return null; // Human quote remains possible when server key is not configured.
  // Origem/destino aceitam texto ou coordenadas salvas (Places/cerca):
  // coordenada evita geocodificar endereço formatado/duplicado de novo.
  const waypoint=v=>v&&typeof v==='object'&&Number.isFinite(Number(v.lat))&&Number.isFinite(Number(v.lng))?{location:{latLng:{latitude:Number(v.lat),longitude:Number(v.lng)}}}:{address:typeof v==='object'?v.address:v};
  const response=await fetch('https://routes.googleapis.com/directions/v2:computeRoutes',{
    method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':key,'X-Goog-FieldMask':'routes.distanceMeters'},
    body:JSON.stringify({origin:waypoint(origin),destination:waypoint(stops.at(-1)),intermediates:stops.slice(0,-1).map(waypoint),travelMode:'DRIVE',routingPreference:'TRAFFIC_UNAWARE',languageCode:'pt-BR',regionCode:'BR'}),
    signal:AbortSignal.timeout(10000)
  });
  if(!response.ok)return null;
  const meters=(await response.json()).routes?.[0]?.distanceMeters;
  return Number.isSafeInteger(meters)&&meters>0&&meters<=300000?meters:null;
}
exports.solicitarEntrega=op(['estabelecimento','adm'],async(a,d)=>{
  const storeId=a.papel==='adm'?id(d.estabelecimentoId):a.entidadeId;
  const eRef=ref('estabelecimentos',storeId),e=(await eRef.get()).data();
  need(e?.ativo===true&&e?.pausadaCobranca!==true,'Estabelecimento inativo ou pausado por cobrança.','permission-denied');
  const stops=Array.isArray(d.destinos)?d.destinos.map(x=>D.clean(x,350)):[];
  need(stops.length>=1&&stops.length<=10&&stops.every(x=>x.length>=8),'Informe de 1 a 10 endereços completos.');
  // Each destination can contain several volumes; the tariff remains based on route and stops.
  const rawVolumes=d.volumesPorDestino===undefined?stops.map(()=>({quantidade:1,descricao:''})):d.volumesPorDestino;
  need(Array.isArray(rawVolumes)&&rawVolumes.length===stops.length,'Informe os volumes de cada destino.');
  const volumesPorDestino=rawVolumes.map(v=>{need(Number.isInteger(v?.quantidade)&&v.quantidade>=1&&v.quantidade<=50,'Informe entre 1 e 50 volumes por destino.');return {quantidade:v.quantidade,descricao:D.clean(v.descricao,180)}});
  const rawDetalhes=d.detalhesDestinos===undefined?stops.map(()=>({numero:'',complemento:''})):d.detalhesDestinos;
  need(Array.isArray(rawDetalhes)&&rawDetalhes.length===stops.length,'Informe número/complemento de cada destino.');
  const detalhesDestinos=rawDetalhes.map(v=>({numero:D.clean(v?.numero,20),complemento:D.clean(v?.complemento,180),...(v?.lat!=null&&v?.lng!=null&&Number.isFinite(Number(v.lat))&&Number.isFinite(Number(v.lng))?{lat:Number(v.lat),lng:Number(v.lng)}:{})}));
  const destinosCompletos=stops.map((x,i)=>x+(detalhesDestinos[i].numero?', nº '+detalhesDestinos[i].numero:'')+(detalhesDestinos[i].complemento?' - '+detalhesDestinos[i].complemento:''));
  const totalVolumes=volumesPorDestino.reduce((n,v)=>n+v.quantidade,0);
  need(totalVolumes<=100,'Limite de 100 volumes por solicitação. Confirme a capacidade de transporte.');
  const rRef=ref('entregas',storeId+'_'+id(d.requestId));
  const existing=await rRef.get();if(existing.exists)return {id:rRef.id,status:existing.data().status};
  // Sem saldo prévio (decisão Rafael 2027-01-02): chamar motoboy exige a
  // conta Mercado Pago da loja conectada; repasse sai dela, já descontadas
  // as taxas da plataforma no split/cobrança. Nada de depósito antecipado.
  need(e.mpConectado===true,'Conecte o Mercado Pago da loja para chamar motoboy da plataforma. Sem saldo prévio: o repasse sai da conta MP da loja.','failed-precondition');
  let meters=null;try{meters=await routeMeters(e.endereco,stops)}catch(_){/* manual quote fallback */}
  return db.runTransaction(async tx=>{
    const r=await tx.get(rRef),store=(await tx.get(eRef)).data(),rates=await readRates(tx);
    if(r.exists)return {id:rRef.id,status:r.data().status};
    need(store?.ativo===true&&store.endereco===e.endereco,'Endereço alterado; solicite novamente.','failed-precondition');
    need(store.mpConectado===true,'Conecte o Mercado Pago da loja para chamar motoboy da plataforma.','failed-precondition');
    if(d.pedidoId!==undefined&&d.pedidoId!==''){
      need(D.validId(d.pedidoId),'Pedido inválido.');
      const pedido=(await tx.get(ref('pedidos',d.pedidoId))).data();
      need(pedido&&pedido.estabelecimentoId===storeId&&['aceito','preparando','pronto'].includes(pedido.status),'Pedido não autorizado para chamar motoboy.','permission-denied');
      if(pedido.endereco?.lat!=null&&detalhesDestinos[0]&&detalhesDestinos[0].lat==null){detalhesDestinos[0].lat=pedido.endereco.lat;detalhesDestinos[0].lng=pedido.endereco.lng}
      const linked=await tx.get(db.collection('entregas').where('pedidoId','==',d.pedidoId));
      need(!linked.docs.some(x=>x.id!==rRef.id&&x.data().status!=='cancelada'),'Este pedido já tem motoboy chamado.','already-exists');
    }
    const q=meters===null?{}:D.quote(meters,stops.length,rates);const {taxaCentavos,repasseCentavos,...qPublico}=q;
    const status=meters===null?'cotacao_pendente':'cotada';
    tx.create(rRef,{estabelecimentoId:storeId,estabelecimentoNome:store.nome,coleta:store.endereco,...(d.pedidoId?{pedidoId:d.pedidoId}:{}),cidade:store.cidade||'',destinos:destinosCompletos,detalhesDestinos,volumesPorDestino,totalVolumes,observacoes:D.clean(d.observacoes,500),...qPublico,status,origemCotacao:meters===null?'manual':'google_routes',eventos:[evento('solicitada'),...(meters===null?[]:[evento('cotada',{totalCentavos:q.totalCentavos})])],criadoEm:now(),atualizadoEm:now()});if(meters!==null)tx.create(ref('entregasFinanceiro',rRef.id),{estabelecimentoId:storeId,totalCentavos:q.totalCentavos,taxaCentavos,repasseCentavos,criadoEm:now()});
    return {id:rRef.id,status};
  });
});
exports.cotarManual=admin(async(a,d)=>{
  const rRef=ref('entregas',id(d.id));return db.runTransaction(async tx=>{
    const r=(await tx.get(rRef)).data(),rates=await readRates(tx);
    need(r?.status==='cotacao_pendente','Solicitação não aguarda cotação.','failed-precondition');
    const q=D.quote(d.distanciaMetros,r.destinos.length,rates);
    tx.update(rRef,{distanciaMetros:q.distanciaMetros,totalCentavos:q.totalCentavos,status:'cotada',origemCotacao:'manual',eventos:FieldValue.arrayUnion(evento('cotada',{totalCentavos:q.totalCentavos})),atualizadoEm:now()});tx.set(ref('entregasFinanceiro',rRef.id),{estabelecimentoId:r.estabelecimentoId,totalCentavos:q.totalCentavos,taxaCentavos:q.taxaCentavos,repasseCentavos:q.repasseCentavos,criadoEm:now()});audit(tx,a.uid,'cotacao_manual',rRef.id);return {ok:true};
  });
});
exports.confirmarEntrega=op(['estabelecimento','adm'],async(a,d)=>{
  const storeId=a.papel==='adm'?id(d.estabelecimentoId):a.entidadeId;
  const rRef=ref('entregas',id(d.id)),eRef=ref('estabelecimentos',storeId);
  return db.runTransaction(async tx=>{
    const r=(await tx.get(rRef)).data(),e=(await tx.get(eRef)).data(),fin=(await tx.get(ref('entregasFinanceiro',rRef.id))).data()||r;
    need(r&&r.estabelecimentoId===storeId&&e?.ativo===true&&e?.pausadaCobranca!==true,'Entrega não autorizada.','permission-denied');
    if(r.status==='aguardando_motoboy')return {ok:true};
    need(r.status==='cotada','Cotação não disponível.','failed-precondition');
    need(e.mpConectado===true,'Conecte o Mercado Pago da loja para chamar motoboy. O repasse sai da conta MP da loja, sem saldo prévio.','failed-precondition');
    // Confirmar = loja autoriza debitar o repasse da conta MP dela ao
    // entregar (Payouts Pix, quando liberado pelo MP). Taxas da plataforma
    // já saem no split do pagamento online ou na cobrança da entrega.
    const reservaCentavos=fin.repasseCentavos;need(D.safeMoney(reservaCentavos)&&reservaCentavos>0,'Repasse inválido.','failed-precondition');
    tx.update(rRef,{status:'aguardando_motoboy',fontePagamento:'mercado_pago_loja',repasseAutorizadoCentavos:reservaCentavos,saldoReservadoCentavos:0,eventos:FieldValue.arrayUnion(evento('confirmada',{totalCentavos:r.totalCentavos,reservaCentavos,fontePagamento:'mercado_pago_loja'})),atualizadoEm:now()});
    tx.create(ref('lancamentos','reserva_'+rRef.id),{tipo:'repasse_autorizado_mp',estabelecimentoId:storeId,entregaId:rRef.id,valorCentavos:reservaCentavos,criadoEm:now()});
    audit(tx,a.uid,'confirmar_entrega',rRef.id);tx.create(ref('ofertas',rRef.id),{estabelecimentoNome:r.estabelecimentoNome,cidade:r.cidade,distanciaMetros:r.distanciaMetros,repasseCentavos:fin.repasseCentavos,paradas:r.destinos.length,totalVolumes:r.totalVolumes||r.destinos.length,criadoEm:now()});
    return {ok:true,notify:{nome:r.estabelecimentoNome,repasseCentavos:fin.repasseCentavos}};
  }).then(async result=>{if(result.notify){try{const pres=await db.collection('presencas').where('online','==',true).limit(500).get();const fresh=pres.docs.filter(x=>D.presenceFresh(x.data()));await pushTo(fresh.map(x=>x.id),'Nova entrega Tocou, Chegou',result.notify.nome+' · você recebe R$ '+(result.notify.repasseCentavos/100).toFixed(2).replace('.',','),'/motoboy')}catch(_){}}return {ok:true}});
});
exports.aceitarEntrega=op(['motoboy'],async(a,d)=>{
  const rRef=ref('entregas',id(d.id)),mRef=ref('motoboys',a.entidadeId);
  return db.runTransaction(async tx=>{
    const r=(await tx.get(rRef)).data(),m=(await tx.get(mRef)).data(),p=(await tx.get(ref('presencas',a.uid))).data();
    if(r?.motoboyUid===a.uid&&r.status==='aceita')return {ok:true};
    need(m?.ativo===true&&D.courierEligible(m)&&anexosOk(m)&&D.presenceFresh(p)&&!m.entregaAtualId,'Você não está disponível para aceitar.','failed-precondition');
    need(r?.status==='aguardando_motoboy','Oferta não está mais disponível.','failed-precondition');
    const fin=(await tx.get(ref('entregasFinanceiro',rRef.id))).data()||r;tx.update(rRef,{status:'aceita',motoboyUid:a.uid,motoboyId:a.entidadeId,aceitaEm:now(),eventos:FieldValue.arrayUnion(evento('aceita')),atualizadoEm:now()});courierView(tx,rRef,r,'aceita',{motoboyUid:a.uid,repasseCentavos:fin.repasseCentavos});
    tx.update(mRef,{entregaAtualId:rRef.id,atualizadoEm:now()});
    tx.delete(ref('ofertas',rRef.id));return {ok:true};
  });
});
exports.avancarEntrega=op(['motoboy','motoboy_proprio'],async(a,d)=>{
  const rRef=ref('entregas',id(d.id)),mRef=ref(coll(a.papel),a.entidadeId);
  if(d.status==='entregue'){
    const before=(await rRef.get()).data();need(before?.motoboyUid===a.uid,'Entrega não autorizada.','permission-denied');
    if(before.pedidoId){
      const result=await db.runTransaction(async tx=>{
        const ped=(await tx.get(ref('pedidos',before.pedidoId))).data(),fin=(await tx.get(ref('pedidosFinanceiro',before.pedidoId))).data()||{};
        if(!ped?.codigoEntrega&&!fin.codigoEntregaHash)return {ok:true};
        const state=D.pinAttemptState(fin);
        if(state.bloqueado)return {ok:false,code:'resource-exhausted',message:'PIN temporariamente bloqueado por tentativas. Aguarde 15 minutos.'};
        if(D.deliveryPinMatches(before.pedidoId,d.codigoEntrega,fin.codigoEntregaHash,ped.codigoEntrega)){
          if(state.tentativas||state.bloqueadoAteMs)tx.set(ref('pedidosFinanceiro',before.pedidoId),{pinTentativas:0,pinBloqueadoAteMs:0,atualizadoEm:now()},{merge:true});
          return {ok:true};
        }
        const tentativas=state.tentativas+1;
        tx.set(ref('pedidosFinanceiro',before.pedidoId),{pinTentativas:tentativas,pinBloqueadoAteMs:tentativas>=5?Date.now()+15*60000:0,atualizadoEm:now()},{merge:true});
        return {ok:false,code:'permission-denied',message:tentativas>=5?'PIN bloqueado por 15 minutos após tentativas inválidas.':'Informe o PIN de entrega correto do cliente.'};
      });
      if(!result.ok)need(false,result.message,result.code);
    }
  }
  let fotoEntrega=null;
  if(d.status==='entregue'&&d.fotoBase64){
    const before=(await rRef.get()).data();need(before?.motoboyUid===a.uid,'Entrega não autorizada.','permission-denied');
    let img;try{img=M.imageData(String(d.fotoBase64).replace(/^data:[^;]+;base64,/,''),d.fotoMime||'image/jpeg')}catch(e){err(e.message)}
    const path='entregas/'+rRef.id+'/comprovacao.'+img.ext;
    await getStorage().bucket(process.env.GCLOUD_PROJECT==='demo-tocou-chegou'?'demo-tocou-chegou.appspot.com':'tocouchegou.firebasestorage.app').file(path).save(img.buffer,{resumable:false,metadata:{contentType:img.mime,contentDisposition:'attachment',cacheControl:'private,no-store'}});
    fotoEntrega={path,mime:img.mime,bytes:img.buffer.length,em:Timestamp.now()};
  }
  return db.runTransaction(async tx=>{
    const r=(await tx.get(rRef)).data(),m=(await tx.get(mRef)).data(),fin=(await tx.get(ref('entregasFinanceiro',rRef.id))).data()||r;
    need(r?.motoboyUid===a.uid&&m?.ativo===true,'Entrega não autorizada.','permission-denied');
    if(r.status===d.status)return {ok:true};
    need(D.canTransition(r.status,d.status),'Transição não permitida.','failed-precondition');
    const update={status:d.status,eventos:FieldValue.arrayUnion(evento(d.status)),atualizadoEm:now()};
    if(d.status==='entregue'){
      const comprovacao=D.clean(d.comprovacao,250);need(comprovacao.length>=3,'Registre a confirmação de entrega.');if(r.pedidoId){const ped=(await tx.get(ref('pedidos',r.pedidoId))).data();const finPin=(await tx.get(ref('pedidosFinanceiro',r.pedidoId))).data()||{};if(ped?.codigoEntrega||finPin.codigoEntregaHash)need(D.deliveryPinMatches(r.pedidoId,d.codigoEntrega,finPin.codigoEntregaHash,ped.codigoEntrega),'Informe o PIN de entrega correto do cliente.','permission-denied');update.pinConfirmado=!!((ped?.codigoEntrega||finPin.codigoEntregaHash)&&D.deliveryPinMatches(r.pedidoId,d.codigoEntrega,finPin.codigoEntregaHash,ped.codigoEntrega))}
      update.entregueEm=now();update.comprovacao=comprovacao;if(fotoEntrega)update.fotoEntrega=fotoEntrega;
      tx.update(mRef,{entregaAtualId:FieldValue.delete(),atualizadoEm:now()});
      if(r.tipo!=='propria'){tx.create(ref('lancamentos','repasse_'+rRef.id),{tipo:'repasse_a_pagar',estabelecimentoId:r.estabelecimentoId,motoboyUid:a.uid,entregaId:rRef.id,valorCentavos:fin.repasseCentavos,criadoEm:now()});tx.create(ref('repassesMotoboy',rRef.id),{estabelecimentoId:r.estabelecimentoId,motoboyUid:a.uid,motoboyId:a.entidadeId,entregaId:rRef.id,valorCentavos:fin.repasseCentavos,fontePagamento:r.fontePagamento||'legado_saldo',status:'pendente',motivo:'aguardando_liberacao_payouts_mp',criadoEm:now(),atualizadoEm:now()});
      tx.create(ref('lancamentos','taxa_'+rRef.id),{tipo:'taxa_plataforma',estabelecimentoId:r.estabelecimentoId,entregaId:rRef.id,valorCentavos:fin.taxaCentavos,criadoEm:now()});if(!r.pedidoId){const B=require('./billing-domain.cjs');tx.set(ref('cobrancasPlataforma','entrega_'+rRef.id),{estabelecimentoId:r.estabelecimentoId,estabelecimentoNome:r.estabelecimentoNome||'',entregaId:rRef.id,tipo:'entrega',taxaPedidoCentavos:0,taxaEntregaPlataformaCentavos:fin.taxaCentavos,totalCentavos:fin.taxaCentavos,periodo:B.periodKey(),status:'aberta',criadoEm:now(),atualizadoEm:now()})}}
    }
    if(r.pedidoId&&(d.status==='em_transporte'||d.status==='entregue'))tx.update(ref('pedidos',r.pedidoId),{status:d.status==='entregue'?'entregue':'saiu_para_entrega',statusEm:now(),eventos:FieldValue.arrayUnion(evento(d.status==='entregue'?'entregue':'saiu_para_entrega')),atualizadoEm:now()});
    tx.update(rRef,update);courierView(tx,rRef,r,d.status,{repasseCentavos:fin.repasseCentavos,comprovacao:update.comprovacao});audit(tx,a.uid,'entrega_'+d.status,rRef.id);return {ok:true};
  });
});
exports.cancelarEntrega=op(['adm','estabelecimento'],async(a,d)=>{
  const rRef=ref('entregas',id(d.id)),reason=D.clean(d.motivo,200);need(reason.length>=3,'Informe o motivo.');
  return db.runTransaction(async tx=>{
    const r=(await tx.get(rRef)).data();need(r&&(a.papel==='adm'||r.estabelecimentoId===a.entidadeId),'Entrega não autorizada.','permission-denied');
    if(r.status==='cancelada')return {ok:true};
    need(['cotacao_pendente','cotada','aguardando_motoboy','aceita'].includes(r.status)&&(a.papel==='adm'||r.status!=='aceita'||r.tipo==='propria'),'Não é possível cancelar nesta etapa.','failed-precondition');
    const refund=r.tipo!=='propria'&&['aguardando_motoboy','aceita'].includes(r.status)&&D.safeMoney(r.saldoReservadoCentavos)&&r.saldoReservadoCentavos>0;const estornoCentavos=refund?r.saldoReservadoCentavos:0;
    // Todas as leituras antes de qualquer escrita (exigência da transação).
    const mRef2=r.motoboyId?ref(r.tipo==='propria'?'motoboysProprios':'motoboys',r.motoboyId):null,m2=mRef2?(await tx.get(mRef2)).data():null;
    const eRef=refund?ref('estabelecimentos',r.estabelecimentoId):null,e=eRef?(await tx.get(eRef)).data():null;
    if(refund)need(D.safeMoney(e?.saldoCentavos)&&D.safeMoney(e.saldoCentavos+estornoCentavos),'Saldo inválido.','failed-precondition');
    const cRef=r.tipo==='propria'&&!r.pedidoId?ref('cobrancasPlataforma','entrega_'+rRef.id):null,c=cRef?(await tx.get(cRef)).data():null;
    // Libera o entregador atribuído na MESMA transação, com ou sem saldo
    // reservado p/ estornar (plataforma e própria).
    if(mRef2&&m2?.entregaAtualId===rRef.id)tx.update(mRef2,{entregaAtualId:FieldValue.delete(),atualizadoEm:now()});
    if(refund){
      tx.update(eRef,{saldoCentavos:e.saldoCentavos+estornoCentavos,atualizadoEm:now()});
      tx.create(ref('lancamentos','estorno_'+rRef.id),{tipo:'estorno',estabelecimentoId:r.estabelecimentoId,entregaId:rRef.id,valorCentavos:estornoCentavos,criadoEm:now()});
    }
    tx.delete(ref('ofertas',rRef.id));if(cRef&&c?.status==='aberta')tx.update(cRef,{status:'cancelada',atualizadoEm:now()});if(r.pedidoId)tx.update(ref('pedidos',r.pedidoId),{entregaId:FieldValue.delete(),status:'pronto',statusEm:now(),atualizadoEm:now()});tx.update(rRef,{status:'cancelada',motivoCancelamento:reason,eventos:FieldValue.arrayUnion(evento('cancelada',{motivo:reason,...(refund?{estornoCentavos}:{})})),atualizadoEm:now()});courierView(tx,rRef,r,'cancelada',{});
    audit(tx,a.uid,'cancelar_entrega',rRef.id);return {ok:true};
  });
});
exports.atualizarPresenca=op(['motoboy','motoboy_proprio'],async(a,d)=>{
  need(typeof d.online==='boolean','Status inválido.');
  const mRef=ref(coll(a.papel),a.entidadeId),pRef=ref('presencas',a.uid);
  return db.runTransaction(async tx=>{
    const m=(await tx.get(mRef)).data();need(m?.ativo===true&&D.courierEligible(m),'Cadastro/elegibilidade indisponível. Complete CPF, CNH categoria A vigente, placa e verificação.','permission-denied');
    if(!d.online){tx.delete(pRef);return {ok:true}}
    need(D.courierEligible(m),'CNH/elegibilidade precisa ser revisada.','failed-precondition');
    const old=(await tx.get(pRef)).data();
    if(old?.atualizadoEm?.toMillis()>Date.now()-10000)return {ok:true};
    // Heartbeat sem mudança (mesma posição arredondada/compartilhamento) e
    // presença ainda fresca: não regrava; o cliente renova em 45s e a
    // expiração é 120s, então a frescura operacional se mantém.
    const latR=d.compartilhar===true&&Number.isFinite(Number(d.lat))?Math.round(Number(d.lat)*1000)/1000:null;
    const lngR=d.compartilhar===true&&Number.isFinite(Number(d.lng))?Math.round(Number(d.lng)*1000)/1000:null;
    if(old?.online===true&&old.atualizadoEm?.toMillis()>Date.now()-40000&&(old.lat??null)===latR&&(old.lng??null)===lngR)return {ok:true};
    const p={online:true,nome:m.nome,atualizadoEm:now(),expiraEm:Timestamp.fromMillis(Date.now()+120000),...(a.papel==='motoboy_proprio'?{estabelecimentoId:m.estabelecimentoId,proprio:true}:{})};
    if(d.compartilhar===true){
      const lat=Number(d.lat),lng=Number(d.lng);
      need(d.lat!=null&&d.lng!=null&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180,'Localização inválida.');
      p.lat=Math.round(lat*1000)/1000;p.lng=Math.round(lng*1000)/1000;
    }
    tx.set(pRef,p);return {ok:true};
  });
});

const attachmentTypes={fotoPerfil:{max:2*1024*1024,mimes:['image/jpeg','image/png','image/webp']},habilitacao:{max:8*1024*1024,mimes:['application/pdf','image/jpeg','image/png']},comprovanteEndereco:{max:8*1024*1024,mimes:['application/pdf','image/jpeg','image/png']},documentoVeiculo:{max:8*1024*1024,mimes:['application/pdf','image/jpeg','image/png']}};
function attachmentData(type,base64,mime){
  const rule=attachmentTypes[type];need(rule&&typeof base64==='string'&&rule.mimes.includes(mime),'Tipo de anexo não permitido.');
  const value=base64.replace(/^data:[^;]+;base64,/,'');need(value.length>0&&value.length<=Math.ceil(rule.max*4/3)+16,'Arquivo excede o tamanho permitido.');
  let buffer;try{buffer=Buffer.from(value,'base64')}catch{err('Arquivo inválido.')}
  need(buffer.length>0&&buffer.length<=rule.max,'Arquivo excede o tamanho permitido.');
  const signature=(buffer.subarray(0,8).toString('hex')||'').toLowerCase(),valid=mime==='application/pdf'?buffer.subarray(0,4).toString()==='%PDF':mime==='image/jpeg'?signature.startsWith('ffd8ff'):mime==='image/png'?signature.startsWith('89504e47'):signature.startsWith('52494646')&&buffer.subarray(8,12).toString()==='WEBP';
  need(valid,'O conteúdo do arquivo não corresponde ao tipo informado.');
  return {buffer,mime,ext:mime==='application/pdf'?'pdf':mime==='image/png'?'png':mime==='image/webp'?'webp':'jpg'};
}
exports.enviarAnexoMotoboy=admin(async(a,d)=>{
  const entityId=id(d.id),typeName=String(d.tipo||''),file=attachmentData(typeName,d.base64,d.mime),mRef=ref('motoboys',entityId),m=(await mRef.get()).data();
  need(m,'Motoboy não encontrado.','not-found');
  const path='motoboys/'+entityId+'/documentos/'+typeName+'.'+file.ext;
  try{
    await getStorage().bucket(process.env.GCLOUD_PROJECT==='demo-tocou-chegou'?'demo-tocou-chegou.appspot.com':'tocouchegou.firebasestorage.app').file(path).save(file.buffer,{resumable:false,metadata:{contentType:file.mime,contentDisposition:'attachment',cacheControl:'private,no-store',metadata:{privado:'true',tipo:typeName}}});
    await db.runTransaction(async tx=>{tx.set(mRef,{anexos:{[typeName]:{estado:'recebido',path,mime:file.mime,bytes:file.buffer.length,atualizadoEm:now()}},atualizadoEm:now()},{merge:true});audit(tx,a.uid,'anexar_documento_motoboy',entityId+':'+typeName)});
    return {ok:true,tipo:typeName};
  }catch(ex){try{await getStorage().bucket(process.env.GCLOUD_PROJECT==='demo-tocou-chegou'?'demo-tocou-chegou.appspot.com':'tocouchegou.firebasestorage.app').file(path).delete({ignoreNotFound:true})}catch{};throw new HttpsError('internal','Não foi possível salvar o anexo. Tente novamente.')}
});
exports.abrirAnexoMotoboy=admin(async(a,d)=>{
  const entityId=id(d.id),typeName=String(d.tipo||''),rule=attachmentTypes[typeName],m=(await ref('motoboys',entityId).get()).data(),attachment=m?.anexos?.[typeName];
  need(rule&&m&&attachment?.estado==='recebido'&&attachment.path,'Anexo não encontrado.','not-found');
  try{await db.collection('auditoria').add({uid:a.uid,acao:'abrir_anexo_motoboy',alvo:entityId+':'+typeName,criadoEm:now()});const [url]=await getStorage().bucket(process.env.GCLOUD_PROJECT==='demo-tocou-chegou'?'demo-tocou-chegou.appspot.com':'tocouchegou.firebasestorage.app').file(attachment.path).getSignedUrl({action:'read',version:'v4',expires:Date.now()+5*60*1000});return {url,expiraEm:Date.now()+5*60*1000}}catch{throw new HttpsError('internal','Não foi possível abrir o anexo.')}
});


// Entrega própria: motoboy da loja usa o app só para rastreio/status, sem valor na tela.
// Valor entre loja e motoboy é combinado entre eles; plataforma cobra R$1 (editável) + taxa do pedido.
exports.salvarEntregaPropria=op(['estabelecimento','adm'],async(a,d)=>{
  const storeId=a.papel==='adm'?id(d.estabelecimentoId):a.entidadeId;
  const taxaMinimaCentavos=d.taxaMinimaCentavos??d.taxaCentavos,porKmCentavos=d.porKmCentavos??0;
  need(typeof d.ativa==='boolean'&&D.safeMoney(taxaMinimaCentavos)&&taxaMinimaCentavos<=100000&&D.safeMoney(porKmCentavos)&&porKmCentavos<=100000,'Informe a taxa mínima e o valor por km da loja (R$ 0 a R$ 1.000 cada).');
  await db.runTransaction(async tx=>{
    const s=(await tx.get(ref('estabelecimentos',storeId))).data();
    need(s?.ativo===true,'Restaurante indisponível.','permission-denied');
    tx.update(ref('estabelecimentos',storeId),{entregaPropria:{ativa:d.ativa,taxaCentavos:taxaMinimaCentavos,taxaMinimaCentavos,porKmCentavos},atualizadoEm:now()});
    audit(tx,a.uid,'salvar_entrega_propria',storeId);
  });return {ok:true};
});
// Motoboy próprio: mesmo login do motoboy da plataforma (telefone + senha no
// PWA), telefone único entre os dois cadastros. E-mail é contato opcional;
// CPF, CNH categoria A vigente, placa e elegibilidade conferida são obrigatórios.
function proprioForm(d){
  const nome=D.clean(d.nome,120),email=D.clean(d.email,254).toLowerCase();
  need(nome.length>=2,'Informe o nome do motoboy.');
  need(!email||D.emailValid(email),'E-mail de contato inválido.');
  const celular=D.normalizePhone(d.celular);
  need(celular,'Informe o telefone brasileiro com DDD do motoboy — é o login dele no app.');
  const cpf=D.digits(d.cpf);
  need(D.validDocument(cpf,'motoboy'),'Informe o CPF válido do motoboy próprio.');
  const placa=D.normalizePlate(D.clean(d.placa,10));
  need(D.validPlate(placa),'Informe a placa válida (Mercosul ABC1D23 ou antiga ABC1234).');
  const cnh=D.clean(d.cnh,30),cnhCategoria=D.clean(d.cnhCategoria,10).toUpperCase(),cnhValidade=D.clean(d.cnhValidade,10);
  need(cnh&&cnhCategoria.includes('A'),'Confira a CNH e a categoria A do motoboy próprio.');
  need(/^\d{4}-\d{2}-\d{2}$/.test(cnhValidade)&&new Date(cnhValidade+'T23:59:59-03:00')>new Date(),'Informe validade da CNH vigente (AAAA-MM-DD).');
  need(d.elegibilidadeVerificada===true,'Confirme que a loja verificou documentação e elegibilidade do motoboy próprio.');
  return {nome,email,celular,celularNorm:celular,cpf,documentoNorm:cpf,placa,cnh,cnhCategoria,cnhValidade,elegibilidadeVerificada:true};
}
exports.cadastrarMotoboyProprio=op(['estabelecimento','adm'],async(a,d)=>{
  const storeId=a.papel==='adm'?id(d.estabelecimentoId):a.entidadeId;
  const data=proprioForm(d),login=D.courierLoginEmail(data.celular);
  need(D.validPassword(d.senha)&&d.senha!==data.celular&&d.senha!==data.celular.slice(2),'Defina uma senha de 10 a 128 caracteres para o motoboy, diferente do telefone.');
  const store=(await ref('estabelecimentos',storeId).get()).data();
  need(store?.ativo===true,'Restaurante indisponível.','permission-denied');
  await assertCourierPhoneFree(data.celular);
  const mRef=db.collection('motoboysProprios').doc(),uid='tc_prop_'+mRef.id;
  try{await auth.createUser({uid,email:login,password:d.senha,displayName:data.nome})}
  catch(ex){if(ex.code==='auth/email-already-exists')err('Este telefone já tem acesso de motoboy. Use outro número ou revise o cadastro existente.','already-exists');throw ex}
  try{
    await db.runTransaction(async tx=>{
      const key=ref('identificadores',publicKey('motoboy-telefone',data.celular)),keySnap=await tx.get(key);
      need(!keySnap.exists,'Este telefone já é o login de outro motoboy.','already-exists');
      tx.set(key,{entidadeId:mRef.id,tipo:'motoboy_proprio'});
      tx.create(mRef,{estabelecimentoId:storeId,...data,authUid:uid,ativo:true,acessoLogin:'telefone',criadoEm:now(),atualizadoEm:now()});
      tx.create(ref('acessos',uid),{papel:'motoboy_proprio',entidadeId:mRef.id,estabelecimentoId:storeId,nome:data.nome,email:data.email,loginEmail:login,ativo:true,atualizadoEm:now()});
      audit(tx,a.uid,'cadastrar_motoboy_proprio',mRef.id);
    });
  }catch(ex){try{await auth.deleteUser(uid)}catch{};throw ex}
  return {id:mRef.id,ok:true};
});
exports.alterarMotoboyProprio=op(['estabelecimento','adm'],async(a,d)=>{
  const storeId=a.papel==='adm'?id(d.estabelecimentoId):a.entidadeId,mRef=ref('motoboysProprios',id(d.id));
  const m=(await mRef.get()).data();
  need(m&&m.estabelecimentoId===storeId,'Motoboy não autorizado.','permission-denied');
  // Edição espelhada (nome/telefone-login/e-mail contato/CPF/placa e, se
  // informada, nova senha). Trocar o telefone migra a conta Auth no mesmo
  // UID; ninguém edita motoboy de outra loja.
  if(d.dados){
    const data=proprioForm(d.dados);
    await assertCourierPhoneFree(data.celular,{coll:'motoboysProprios',id:mRef.id});
    if(d.senha)need(D.validPassword(d.senha)&&d.senha!==data.celular&&d.senha!==data.celular.slice(2),'Defina uma senha de 10 a 128 caracteres, diferente do telefone.');
    await db.runTransaction(async tx=>{
      const current=(await tx.get(mRef)).data();
      need(current&&current.estabelecimentoId===storeId,'Motoboy não autorizado.','permission-denied');
      const key=ref('identificadores',publicKey('motoboy-telefone',data.celular)),keySnap=await tx.get(key);
      need(!keySnap.exists||keySnap.data().entidadeId===mRef.id,'Este telefone já é o login de outro motoboy.','already-exists');
      const oldPhone=D.normalizePhone(current.celularNorm||current.celular);
      const oldKey=oldPhone&&oldPhone!==data.celular?ref('identificadores',publicKey('motoboy-telefone',oldPhone)):null;
      const oldSnap=oldKey?await tx.get(oldKey):null;
      tx.set(key,{entidadeId:mRef.id,tipo:'motoboy_proprio'});
      if(oldSnap?.exists&&oldSnap.data().entidadeId===mRef.id)tx.delete(oldKey);
      tx.update(mRef,{...data,atualizadoEm:now()});
      if(current.authUid)tx.update(ref('acessos',current.authUid),{nome:data.nome,email:data.email,atualizadoEm:now()});
      audit(tx,a.uid,'editar_motoboy_proprio',mRef.id);
    });
    let pendente=false;
    if(m.authUid&&(m.acessoLogin!=='telefone'||D.normalizePhone(m.celularNorm||m.celular)!==data.celular)){
      try{await migrateCourierLogin('motoboysProprios',mRef.id,{phone:data.celular,contactEmail:data.email,nome:data.nome})}catch{pendente=true}
    }
    if(d.senha){
      need(m.authUid,'Motoboy sem acesso vinculado.','failed-precondition');
      await auth.updateUser(m.authUid,{password:d.senha,displayName:data.nome});
      await auth.revokeRefreshTokens(m.authUid);
      await ref('acessos',m.authUid).update({senhaRedefinidaEmSeg:Math.floor(Date.now()/1000),atualizadoEm:now()});
    }
    return pendente?{ok:true,pendente:true,mensagem:'Motoboy salvo. O login pelo telefone será concluído no primeiro acesso dele.'}:{ok:true};
  }
  need(typeof d.ativo==='boolean','Status inválido.');
  await db.runTransaction(async tx=>{
    const current=(await tx.get(mRef)).data();
    need(current&&current.estabelecimentoId===storeId,'Motoboy não autorizado.','permission-denied');
    tx.update(mRef,{ativo:d.ativo,atualizadoEm:now()});
    if(current.authUid)tx.update(ref('acessos',current.authUid),{ativo:d.ativo,atualizadoEm:now()});
    if(!d.ativo&&current.authUid)tx.delete(ref('presencas',current.authUid));
    audit(tx,a.uid,d.ativo?'reativar_motoboy_proprio':'suspender_motoboy_proprio',mRef.id);
  });return {ok:true};
});
exports.atribuirMotoboyProprio=op(['estabelecimento','adm'],async(a,d)=>{
  const storeId=a.papel==='adm'?id(d.estabelecimentoId):a.entidadeId;
  const pRef=ref('pedidos',id(d.pedidoId)),mRef=ref('motoboysProprios',id(d.motoboyProprioId));
  const rRef=ref('entregas',pRef.id+'_propria');
  const result=await db.runTransaction(async tx=>{
    const p=(await tx.get(pRef)).data(),m=(await tx.get(mRef)).data(),store=(await tx.get(ref('estabelecimentos',storeId))).data();
    need(p&&p.estabelecimentoId===storeId&&p.tipoEntrega==='entrega','Pedido não autorizado.','permission-denied');
    need(store?.ativo===true&&store.pausadaCobranca!==true,'Loja inativa ou pausada por cobrança.','permission-denied');
    need(['aceito','preparando','pronto'].includes(p.status)&&!p.entregaId,'Aceite o pedido antes de atribuir o motoboy próprio.','failed-precondition');
    need(m&&m.estabelecimentoId===storeId&&m.ativo===true&&m.authUid&&!m.entregaAtualId,'Motoboy próprio indisponível.','failed-precondition');
    need(D.courierEligible(m),'Complete CPF, CNH categoria A vigente, placa e elegibilidade do motoboy próprio antes de atribuir.','failed-precondition');
    const r={estabelecimentoId:storeId,estabelecimentoNome:store.nome,coleta:store.endereco,pedidoId:pRef.id,tipo:'propria',cidade:store.cidade||'',destinos:[p.endereco.completo],detalhesDestinos:[{numero:p.endereco.numero||'',complemento:p.endereco.complemento||'',...(p.endereco.lat!=null?{lat:p.endereco.lat,lng:p.endereco.lng}:{})}],volumesPorDestino:[{quantidade:1,descricao:'Pedido #'+pRef.id.slice(-8)+' · '+p.cliente.nome}],totalVolumes:1,observacoes:'Entrega própria · '+p.cliente.nome+' · '+p.cliente.celular,distanciaMetros:p.distanciaMetros||null,totalCentavos:p.taxaEntregaCentavos,status:'aceita',motoboyUid:m.authUid,motoboyId:mRef.id,eventos:[evento('atribuida_propria')],criadoEm:now(),atualizadoEm:now()};
    tx.create(rRef,r);
    courierView(tx,rRef,r,'aceita',{motoboyUid:m.authUid});
    tx.update(mRef,{entregaAtualId:rRef.id,atualizadoEm:now()});
    tx.update(pRef,{entregaId:rRef.id,modoEntregaEscolhido:'propria',eventos:FieldValue.arrayUnion(evento('motoboy_proprio_atribuido')),atualizadoEm:now()});
    audit(tx,a.uid,'atribuir_motoboy_proprio',rRef.id);
    return {ok:true,id:rRef.id,motoboyUid:m.authUid,estabelecimentoNome:store.nome};
  });
  // Motoboy próprio também precisa ser avisado: sem oferta/valor, só a
  // entrega da loja dele para monitorar no PWA.
  pushTo([result.motoboyUid],'Entrega da sua loja',result.estabelecimentoNome+' atribuiu uma entrega para você acompanhar no app.','/motoboy').catch(()=>{});
  return {ok:true,id:result.id};
});
// Entrega própria avulsa (fora de pedido do cardápio): a loja usa o
// motoboy dela só p/ monitoramento/status. Sem valor/repasse p/ motoboy;
// a plataforma cobra só a taxa de monitoramento (taxaEntregaPropriaCentavos,
// hoje R$ 1) em cobrancasPlataforma. Não exige Mercado Pago conectado.
exports.criarEntregaPropria=op(['estabelecimento','adm'],async(a,d)=>{
  const storeId=a.papel==='adm'?id(d.estabelecimentoId):a.entidadeId;
  const eRef=ref('estabelecimentos',storeId),e=(await eRef.get()).data();
  need(e?.ativo===true&&e?.pausadaCobranca!==true,'Estabelecimento inativo ou pausado por cobrança.','permission-denied');
  const stops=Array.isArray(d.destinos)?d.destinos.map(x=>D.clean(x,350)):[];
  need(stops.length>=1&&stops.length<=10&&stops.every(x=>x.length>=8),'Informe de 1 a 10 endereços completos.');
  const rawVolumes=d.volumesPorDestino===undefined?stops.map(()=>({quantidade:1,descricao:''})):d.volumesPorDestino;
  need(Array.isArray(rawVolumes)&&rawVolumes.length===stops.length,'Informe os volumes de cada destino.');
  const volumesPorDestino=rawVolumes.map(v=>{need(Number.isInteger(v?.quantidade)&&v.quantidade>=1&&v.quantidade<=50,'Informe entre 1 e 50 volumes por destino.');return {quantidade:v.quantidade,descricao:D.clean(v.descricao,180)}});
  const rawDetalhes=d.detalhesDestinos===undefined?stops.map(()=>({numero:'',complemento:''})):d.detalhesDestinos;
  need(Array.isArray(rawDetalhes)&&rawDetalhes.length===stops.length,'Informe número/complemento de cada destino.');
  const detalhesDestinos=rawDetalhes.map(v=>({numero:D.clean(v?.numero,20),complemento:D.clean(v?.complemento,180),...(v?.lat!=null&&v?.lng!=null&&Number.isFinite(Number(v.lat))&&Number.isFinite(Number(v.lng))?{lat:Number(v.lat),lng:Number(v.lng)}:{})}));
  const destinosCompletos=stops.map((x,i)=>x+(detalhesDestinos[i].numero?', nº '+detalhesDestinos[i].numero:'')+(detalhesDestinos[i].complemento?' - '+detalhesDestinos[i].complemento:''));
  const totalVolumes=volumesPorDestino.reduce((n,v)=>n+v.quantidade,0);
  need(totalVolumes<=100,'Limite de 100 volumes por solicitação.');
  const rRef=ref('entregas',storeId+'_'+id(d.requestId)),mRef=ref('motoboysProprios',id(d.motoboyProprioId));
  const result=await db.runTransaction(async tx=>{
    const existing=await tx.get(rRef);
    if(existing.exists){need(existing.data().tipo==='propria','Solicitação já registrada.','already-exists');return {ok:true,id:rRef.id,status:existing.data().status,existente:true}}
    const store=(await tx.get(eRef)).data(),m=(await tx.get(mRef)).data(),rates=await readRates(tx);
    need(store?.ativo===true&&store.pausadaCobranca!==true,'Loja inativa ou pausada por cobrança.','permission-denied');
    need(m&&m.estabelecimentoId===storeId&&m.ativo===true&&m.authUid&&!m.entregaAtualId,'Motoboy próprio indisponível.','failed-precondition');
    need(D.courierEligible(m),'Complete CPF, CNH categoria A vigente, placa e elegibilidade do motoboy próprio antes de atribuir.','failed-precondition');
    const taxaCentavos=rates.taxaEntregaPropriaCentavos??100;
    need(D.safeMoney(taxaCentavos),'Taxa de monitoramento inválida.','failed-precondition');
    const r={estabelecimentoId:storeId,estabelecimentoNome:store.nome,coleta:store.endereco,tipo:'propria',cidade:store.cidade||'',destinos:destinosCompletos,detalhesDestinos,volumesPorDestino,totalVolumes,observacoes:D.clean(d.observacoes,500),distanciaMetros:null,totalCentavos:taxaCentavos,status:'aceita',motoboyUid:m.authUid,motoboyId:mRef.id,eventos:[evento('atribuida_propria')],criadoEm:now(),atualizadoEm:now()};
    tx.create(rRef,r);
    courierView(tx,rRef,r,'aceita',{motoboyUid:m.authUid});
    tx.create(ref('entregasFinanceiro',rRef.id),{estabelecimentoId:storeId,totalCentavos:taxaCentavos,taxaCentavos,repasseCentavos:0,criadoEm:now()});
    const B=require('./billing-domain.cjs');
    tx.create(ref('cobrancasPlataforma','entrega_'+rRef.id),{estabelecimentoId:storeId,estabelecimentoNome:store.nome||'',entregaId:rRef.id,tipo:'entrega_propria',taxaPedidoCentavos:0,taxaEntregaPlataformaCentavos:taxaCentavos,totalCentavos:taxaCentavos,periodo:B.periodKey(),status:'aberta',criadoEm:now(),atualizadoEm:now()});
    tx.update(mRef,{entregaAtualId:rRef.id,atualizadoEm:now()});
    audit(tx,a.uid,'criar_entrega_propria',rRef.id);
    return {ok:true,id:rRef.id,status:'aceita',motoboyUid:m.authUid,estabelecimentoNome:store.nome,taxaCentavos};
  });
  if(!result.existente)pushTo([result.motoboyUid],'Entrega da sua loja',result.estabelecimentoNome+' atribuiu uma entrega para você acompanhar no app.','/motoboy').catch(()=>{});
  return {ok:true,id:result.id,status:result.status,taxaCentavos:result.taxaCentavos};
});


exports.rastrearEntregaLoja=op(['adm','estabelecimento'],async(a,d)=>{
  const r=(await ref('entregas',id(d.id)).get()).data();
  need(r&&(a.papel==='adm'||r.estabelecimentoId===a.entidadeId),'Entrega não autorizada.','permission-denied');
  let local=null;
  if(r.motoboyUid&&['aceita','coletada','em_transporte'].includes(r.status)){const pres=(await ref('presencas',r.motoboyUid).get()).data();
    if(pres?.online&&pres.lat!=null&&pres.atualizadoEm?.toMillis()>Date.now()-180000)local={lat:pres.lat,lng:pres.lng,nome:pres.nome||'Motoboy',em:pres.atualizadoEm.toMillis()};}
  return {ok:true,status:r.status,motoboyLocal:local};
});
// Mapa operacional: ADM vê todas as lojas e motoboys online; a loja vê a
// própria loja e a disponibilidade (presença/posição aproximada) dos
// motoboys online da plataforma + os próprios dela. Nenhum detalhe de
// entrega/cliente/pedido sai daqui — acompanhamento só da entrega da
// própria loja, via rastrearEntregaLoja e regras de entregas/pedidos.
exports.mapaOperacional=op(['adm','estabelecimento'],async(a,d)=>{
  const adm=a.papel==='adm';
  const storeId=adm?(d.estabelecimentoId?id(d.estabelecimentoId):null):a.entidadeId;
  const [storesSnap,presSnap]=await Promise.all([
    adm&&!storeId?db.collection('estabelecimentos').limit(300).get():db.collection('estabelecimentos').where('__name__','==',storeId).get(),
    db.collection('presencas').where('online','==',true).limit(300).get(),
  ]);
  const lojas=storesSnap.docs.map(x=>{const e=x.data();return {id:x.id,nome:e.nome||'Loja',cerca:e.cerca||null,ativo:e.ativo!==false,producaoAtiva:e.producaoAtiva===true,cidade:e.cidade||''}});
  const nomeLoja=Object.fromEntries(lojas.map(l=>[l.id,l.nome]));
  const motoboys=presSnap.docs.map(x=>x.data()).filter(p=>p.online===true&&p.atualizadoEm?.toMillis()>Date.now()-120000)
    .filter(p=>adm||!p.estabelecimentoId||p.estabelecimentoId===storeId)
    .map(p=>({nome:adm?(p.nome||'Motoboy'):String(p.nome||'Motoboy').trim().split(/\s+/)[0],proprio:p.proprio===true,...(adm&&p.estabelecimentoId?{estabelecimentoNome:nomeLoja[p.estabelecimentoId]||'Loja'}:{}),...(p.lat!=null?{lat:p.lat,lng:p.lng}:{}),atualizadoEm:p.atualizadoEm.toMillis()}));
  return {ok:true,lojas,motoboys,lojasTruncadas:storesSnap.size>=300,motoboysTruncados:presSnap.size>=300,em:Date.now()};
});
// Push real: FCM web (loja/cliente/motoboy PWA) e Expo (app). Sem token, nada quebra.
async function pushTo(uids,title,body,url='/'){
  try{
    const list=[...new Set((uids||[]).filter(Boolean))];if(!list.length)return;
    const toks=await Promise.all(list.map(u=>ref('pushTokens',u).get()));
    const fcm=toks.filter(t=>t.exists&&t.data().tipo!=='expo').map(t=>t.data().token);
    const expo=toks.filter(t=>t.exists&&t.data().tipo==='expo').map(t=>({to:t.data().token,title,body,sound:'default'}));
    const {chunk}=require('./billing-domain.cjs');
    if(fcm.length){const {getMessaging}=require('firebase-admin/messaging');for(const lote of chunk(fcm,500)){const r=await getMessaging().sendEachForMulticast({tokens:lote,notification:{title,body},webpush:{fcmOptions:{link:url}}}).catch(()=>null);if(r&&r.failureCount)require('./observability.cjs').log('WARN',{event:'push_fcm_falhas',falhas:r.failureCount,total:lote.length})}}
    for(const lote of chunk(expo,100))await fetch('https://exp.host/--/api/v2/push/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(lote),signal:AbortSignal.timeout(8000)}).catch(()=>{});
  }catch(_){}
}
// Foto de comprovação da entrega: motoboy envia, arquivo privado no Storage.
const M=require('./menu-domain.cjs');
exports.obterFotoEntrega=onCall({region:'us-central1',timeoutSeconds:30,maxInstances:10},async request=>{
  const d=request.data||{};
  const ip=String(request.rawRequest?.ip||'desconhecido').slice(0,100),hour=Math.floor(Date.now()/3600000);
  const limiteRef=ref('cardapioLimites',publicKey('foto-entrega',hour+':'+ip));
  await db.runTransaction(async tx=>{const s=await tx.get(limiteRef);need((s.data()?.total||0)<60,'Limite de solicitações. Tente mais tarde.','resource-exhausted');tx.set(limiteRef,{total:FieldValue.increment(1),expiraEm:Timestamp.fromMillis(Date.now()+86400000)},{merge:true})});
  const r=(await ref('entregas',id(d.id)).get()).data();
  need(r?.fotoEntrega?.path,'Foto de entrega não disponível.','not-found');
  let allowed=false;
  if(request.auth){const a=(await ref('acessos',request.auth.uid).get()).data();
    allowed=a?.ativo===true&&(a.papel==='adm'&&request.auth.token.admin===true||a.papel==='estabelecimento'&&a.entidadeId===r.estabelecimentoId||r.motoboyUid===request.auth.uid);}
  if(!allowed&&r.pedidoId&&request.auth){const ped=(await ref('pedidos',r.pedidoId).get()).data();allowed=ped?.clienteUid===request.auth.uid;}
  if(!allowed&&r.pedidoId&&d.celular){const M2=M;const cel=(()=>{try{return M2.normalizeContact('telefone',d.celular)}catch{return ''}})();const ped=(await ref('pedidos',r.pedidoId).get()).data();allowed=!!cel&&ped?.cliente?.celular===cel;}
  need(allowed,'Foto não autorizada.','permission-denied');
  const bucket=getStorage().bucket(process.env.GCLOUD_PROJECT==='demo-tocou-chegou'?'demo-tocou-chegou.appspot.com':'tocouchegou.firebasestorage.app');
  const [url]=await bucket.file(r.fotoEntrega.path).getSignedUrl({action:'read',version:'v4',expires:Date.now()+10*60*1000});
  return {url,expiraEm:Date.now()+10*60*1000};
});

Object.assign(exports,require("./menu.cjs")({db,ref,now,need,id,op,admin,audit}));
Object.assign(exports,require("./orders.cjs")({db,ref,now,need,id,op,audit,readRates,routeMeters,pushTo}));
Object.assign(exports,require("./customer.cjs")({db,ref,now,need,id,op,audit,auth}));
Object.assign(exports,require("./billing.cjs")({db,ref,now,need,id,op,admin,audit}));
Object.assign(exports,require("./tables.cjs")({db,ref,now,need,id,op,audit,auth}));
// Saúde pública sem dados: prova que as Functions respondem (monitoramento).
exports.saude=onRequest({region:'us-central1',invoker:'public',maxInstances:2},(req,res)=>{res.set('Cache-Control','no-store');res.status(200).json({ok:true,servico:'tocou-chegou',em:new Date().toISOString()})});
// Porta temporária encerrada: responde 404 (excluir a função exige --force no deploy).
exports.diagMotoboyTemp=onRequest({region:'us-central1',invoker:'public'},(req,res)=>res.status(404).json({erro:'nao encontrado'}));
exports.importarCardapioTemp=onRequest({region:'us-central1',invoker:'public'},(req,res)=>res.status(404).json({erro:'nao encontrado'}));
