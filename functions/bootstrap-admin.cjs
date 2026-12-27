// Run only with the project's authorized service account. No passwords are created or logged.
const {initializeApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const D=require('./domain.cjs');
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
  }
  if(pending)await batch.commit();
}
async function main(){
  await migrateRates();
  await backfillVitrine();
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
main().catch(e=>{console.error('Bootstrap administrativo interrompido:',e.message);process.exitCode=1});
