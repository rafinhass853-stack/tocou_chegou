// Run only with the project's authorized service account. No passwords are created or logged.
const {initializeApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const D=require('./domain.cjs');
const M=require('./menu-domain.cjs');
const {provisionAdmin}=require('./provision-admin.cjs');
// Provisionamento único autorizado pelo Rafael em 2027-01-01: sócio Valter como ADM,
// com acesso semelhante ao dele. O marcador interno garante que roda uma só vez:
// se um dia o acesso dele for removido, deploys futuros NÃO reativam.
const PROVISIONAMENTO_UNICO_VALTER={uid:'zeWlDfQL79WtSikV234uDhfmXW73',nome:'Valter',marcador:'interno/provisionAdminValterV1'};
initializeApp({projectId:process.env.GCLOUD_PROJECT||'tocouchegou'});
const auth=getAuth(),db=getFirestore();
async function migrateRates(){
  await db.runTransaction(async tx=>{
    const target=db.doc('config/tarifasV2'),current=await tx.get(target);
    if(current.exists)return;
    const old=(await tx.get(db.doc('config/precos'))).data();
    const mapped=old?{minimoCentavos:Math.round(Number(old.minimo)*100),baseCentavos:Math.round(Number(old.base)*100),porKmCentavos:Math.round(Number(old.porKm)*100),paradaExtraCentavos:Math.round(Number(old.paradaExtra)*100),taxaEntregaPlataformaCentavos:100,taxaPedidoCentavos:299,taxaEntregaPropriaCentavos:100}:D.defaultRates;
    if(!D.ratesValid(mapped))throw Error('Tarifa anterior inválida; revise config/precos antes do deploy.');
    tx.create(target,{...mapped,atualizadoEm:FieldValue.serverTimestamp()});
  });
}
async function backfillVitrine(){
  const menus=await db.collection('cardapiosPublicos').where('publicado','==',true).get();
  let batch=db.batch(),pending=0;
  for(const doc of menus.docs){
    const store=(await db.doc('estabelecimentos/'+doc.data().estabelecimentoId).get()).data();
    const producaoAtiva=store?.producaoAtiva===true;
    const vitrine=store?.ativo===true&&producaoAtiva&&store?.pausadaCobranca!==true;
    if(doc.data().vitrine!==vitrine||doc.data().producaoAtiva!==producaoAtiva){batch.set(doc.ref,{vitrine,producaoAtiva},{merge:true});if(++pending===400){await batch.commit();batch=db.batch();pending=0}}
    // Migração segura da vitrine enxuta: cria/atualiza o resumo sem apagar
    // o cardápio completo legado; só grava quando difere (deploy repetido
    // não regrava tudo).
    const slim=M.vitrineProjection({...doc.data(),slug:doc.id,vitrine,producaoAtiva});
    const slimRef=db.doc('vitrinePublica/'+doc.id),atual=(await slimRef.get()).data();
    if(JSON.stringify(atual)!==JSON.stringify(slim)){batch.set(slimRef,slim);if(++pending===400){await batch.commit();batch=db.batch();pending=0}}
  }
  if(pending)await batch.commit();
}
async function provisionValterOnce(){
  const markerRef=db.doc(PROVISIONAMENTO_UNICO_VALTER.marcador);
  if((await markerRef.get()).exists){console.log('Provisionamento único do Valter já executado; nada a fazer.');return}
  // Guard recusando (outro papel, conta desativada/sem e-mail) lança erro e o deploy
  // falha de forma visível, em vez de anunciar ativação que não houve.
  const result=await provisionAdmin({auth,db,uid:PROVISIONAMENTO_UNICO_VALTER.uid,nome:PROVISIONAMENTO_UNICO_VALTER.nome,actor:'bootstrap:provisionamento-unico-valter',serverTimestamp:()=>FieldValue.serverTimestamp()});
  // Marcador só depois do sucesso confirmado (acesso adm ativo + claim verificados).
  try{await markerRef.create({uid:PROVISIONAMENTO_UNICO_VALTER.uid,acao:result.action,criadoEm:FieldValue.serverTimestamp()})}
  catch(e){const current=await markerRef.get();if(!current.exists||current.data().uid!==PROVISIONAMENTO_UNICO_VALTER.uid)throw e}
  console.log('Valter provisionado como ADM ('+result.action+'). Ele deve sair e entrar de novo em tocouchegou.web.app/portalsecretoadm.');
}
async function ensureMainAdmin(){
  const markerRef=db.doc('interno/bootstrapAdminV2'),marker=await markerRef.get();
  const email=process.env.BOOTSTRAP_ADMIN_EMAIL;
  let user;
  if(marker.exists){user=await auth.getUser(marker.data().uid)}
  else {if(!email)throw Error('BOOTSTRAP_ADMIN_EMAIL deve indicar a conta administrativa existente.');user=await auth.getUserByEmail(email)}
  if(user.disabled)throw Error('Conta administrativa desativada. Revise antes do deploy.');
  const accessRef=db.doc('acessos/'+user.uid);
  if(marker.exists){
    const current=await accessRef.get();
    if(current.data()?.papel!=='adm'||current.data()?.ativo!==true||user.customClaims?.admin!==true)throw Error('Administrador previamente provisionado não está ativo. Revise manualmente.');
    // Nome exibido no painel é o da pessoa, não genérico: corrige registros
    // antigos gravados como "Administrador" (displayName ou nome do e-mail).
    const nomeAtual=String(current.data()?.nome||'').trim();
    if(!nomeAtual||['administrador','administradora','adm'].includes(nomeAtual.toLowerCase())){
      const derivado=String(user.email||'').split('@')[0].replace(/[._-]+/g,' ').trim().split(' ').filter(Boolean).map(w=>w[0].toUpperCase()+w.slice(1)).join(' ');
      const nome=user.displayName||derivado;
      if(nome)await accessRef.set({nome,email:user.email,atualizadoEm:FieldValue.serverTimestamp()},{merge:true});
    }
    console.log('Administrador já provisionado.');return;
  }
  await db.runTransaction(async tx=>{
    const existing=await tx.get(markerRef);
    if(existing.exists&&existing.data().uid!==user.uid)throw Error('Bootstrap conflitante.');
    tx.set(accessRef,{nome:user.displayName||'Administrador',email:user.email,papel:'adm',ativo:true,atualizadoEm:FieldValue.serverTimestamp()},{merge:true});
    // The marker is written only after the custom claim is assigned below.
  });
  await auth.setCustomUserClaims(user.uid,{...user.customClaims,admin:true});
  await markerRef.create({uid:user.uid,criadoEm:FieldValue.serverTimestamp()});
  console.log('Administrador existente provisionado. Faça novo login para renovar o token.');
}
async function main(){
  await migrateRates();
  await backfillVitrine();
  await ensureMainAdmin();
  await provisionValterOnce();
}
main().catch(e=>{console.error('Bootstrap administrativo interrompido:',e.message);process.exitCode=1});
