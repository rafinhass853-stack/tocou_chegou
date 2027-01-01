// Provisiona um administrador adicional (multi-ADM), de forma idempotente.
// Run only with the project's authorized service account. No passwords are created or logged.
// Uso:
//   node functions/provision-admin.cjs --uid=<UID> [--nome="Nome"]          (dry-run, padrão)
//   node functions/provision-admin.cjs --uid=<UID> [--nome="Nome"] --apply  (grava em produção)
// UID também pode vir de PROVISION_ADMIN_UID. Nunca hardcode UID neste arquivo.
//
// Acesso ADM exige o par: acessos/{uid} {papel:'adm', ativo:true} + custom claim admin:true
// (firestore.rules, functions/index.cjs role(), rota /portalsecretoadm). Este script grava os dois.

function evaluateProvision({user, existingAccess}={}){
  if(!user||!user.uid)return{action:'refuse',reason:'Conta Auth não encontrada para o UID informado.'};
  if(user.disabled)return{action:'refuse',reason:'Conta desativada no Firebase Auth. Revise antes de provisionar.'};
  if(!user.email)return{action:'refuse',reason:'Conta sem e-mail no Firebase Auth. ADM entra por e-mail + senha; defina o e-mail antes.'};
  if(existingAccess){
    if(existingAccess.papel!=='adm')return{action:'refuse',reason:`Já existe acesso com papel '${existingAccess.papel}' para este UID. Não converto loja/motoboy/cliente em ADM; revise manualmente.`};
    if(existingAccess.entidadeId||existingAccess.estabelecimentoId)return{action:'refuse',reason:'Acesso ADM existente tem vínculo de entidade/loja. Revise manualmente antes de provisionar.'};
    if(existingAccess.ativo===true&&user.customClaims?.admin===true)return{action:'already',reason:'Administrador já provisionado e ativo (papel + claim). Nada a fazer.'};
  }
  return{action:'provision',reason:existingAccess?'Completar/reativar acesso ADM existente (papel e/ou claim faltando).':'Novo administrador: criar acesso ADM e claim.'};
}

function parseArgs(argv,env={}){
  const out={uid:env.PROVISION_ADMIN_UID||'',nome:env.PROVISION_ADMIN_NOME||'',apply:false};
  for(const arg of argv){
    if(arg==='--apply')out.apply=true;
    else if(arg==='--dry-run')out.apply=false;
    else if(arg.startsWith('--uid='))out.uid=arg.slice(6).trim();
    else if(arg.startsWith('--nome='))out.nome=arg.slice(7).trim();
    else throw Error(`Argumento desconhecido: ${arg}. Use --uid=<UID> [--nome="Nome"] [--apply].`);
  }
  if(!out.uid)throw Error('Informe o UID alvo: --uid=<UID> ou PROVISION_ADMIN_UID.');
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(out.uid))throw Error('UID em formato inválido.');
  return out;
}

// Provisiona de fato (grava acesso + auditoria + claim) reutilizando o guard.
// Lança erro visível se o guard recusar; retorna {action:'already'|'provisioned'}.
async function provisionAdmin({auth,db,uid,nome='',actor='script:provision-admin',serverTimestamp,log=console.log}){
  const user=await auth.getUser(uid).catch(()=>null);
  const accessRef=db.doc('acessos/'+uid);
  const existingAccess=(await accessRef.get()).data()||null;
  const verdict=evaluateProvision({user,existingAccess});
  log(`[provision-admin] ${verdict.reason}`);
  if(verdict.action==='refuse')throw Error('Provisionamento recusado: '+verdict.reason+' Nenhuma escrita feita.');
  if(verdict.action==='already')return{action:'already'};
  const accessDoc={nome:nome||user.displayName||'Administrador',email:user.email,papel:'adm',ativo:true,atualizadoEm:serverTimestamp()};
  await db.runTransaction(async tx=>{
    const current=(await tx.get(accessRef)).data()||null;
    const recheck=evaluateProvision({user,existingAccess:current});
    if(recheck.action==='refuse')throw Error(recheck.reason);
    tx.set(accessRef,accessDoc,{merge:true});
    tx.set(db.collection('auditoria').doc(),{uid:actor,acao:'provisionar_adm',alvo:uid,criadoEm:serverTimestamp()});
  });
  // Claim depois do documento: se falhar aqui, papel sem claim não concede acesso (seguro) e basta rodar de novo.
  const fresh=await auth.getUser(uid);
  await auth.setCustomUserClaims(uid,{...fresh.customClaims,admin:true});
  const [savedAccess,savedUser]=await Promise.all([accessRef.get(),auth.getUser(uid)]);
  if(savedAccess.data()?.papel!=='adm'||savedAccess.data()?.ativo!==true||savedUser.customClaims?.admin!==true)throw Error('Verificação pós-provisionamento falhou. Rode de novo ou revise manualmente.');
  log('Administrador provisionado e verificado (papel adm ativo + claim admin:true).');
  return{action:'provisioned'};
}

async function main(){
  const {uid,nome,apply}=parseArgs(process.argv.slice(2),process.env);
  const {initializeApp}=require('firebase-admin/app');
  const {getAuth}=require('firebase-admin/auth');
  const {getFirestore,FieldValue}=require('firebase-admin/firestore');
  initializeApp({projectId:process.env.GCLOUD_PROJECT||'tocouchegou'});
  const auth=getAuth(),db=getFirestore();
  if(!apply){
    const user=await auth.getUser(uid).catch(()=>null);
    const existingAccess=(await db.doc('acessos/'+uid).get()).data()||null;
    const verdict=evaluateProvision({user,existingAccess});
    console.log(`[provision-admin] ${verdict.reason}`);
    if(verdict.action==='refuse')throw Error('Provisionamento recusado. Nenhuma escrita feita.');
    if(verdict.action==='already'){console.log('Nada gravado. Se a sessão estiver antiga, saia e entre de novo em tocouchegou.web.app/portalsecretoadm.');return}
    console.log('[dry-run] Gravaria acessos/{uid} =',JSON.stringify({nome:nome||user.displayName||'Administrador',email:user.email,papel:'adm',ativo:true,atualizadoEm:'<serverTimestamp>'}));
    console.log('[dry-run] Setaria custom claim admin:true preservando as claims existentes e gravaria auditoria (acao=provisionar_adm).');
    console.log('[dry-run] Nenhuma escrita feita. Repita com --apply para ativar em produção.');
    return;
  }
  const result=await provisionAdmin({auth,db,uid,nome,actor:process.env.PROVISION_ADMIN_ACTOR||'script:provision-admin',serverTimestamp:()=>FieldValue.serverTimestamp()});
  if(result.action==='already')console.log('Nada gravado. Se a sessão estiver antiga, saia e entre de novo em tocouchegou.web.app/portalsecretoadm.');
  else console.log('Peça para ele sair e entrar de novo em tocouchegou.web.app/portalsecretoadm para renovar o token.');
}

if(require.main===module)main().catch(e=>{console.error('[provision-admin] Interrompido:',e.message);process.exitCode=1});
module.exports={evaluateProvision,parseArgs,provisionAdmin};
