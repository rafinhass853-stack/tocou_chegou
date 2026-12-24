// Executed after restrictive rules are published. Removes credential fields only.
const {initializeApp}=require('firebase-admin/app');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
initializeApp({projectId:process.env.GCLOUD_PROJECT||'tocouchegou'});
const db=getFirestore();
async function main(){
  let count=0;
  for(const name of ['estabelecimentos','motoboys']){
    const snapshot=await db.collection(name).get();
    let batch=db.batch(),n=0;
    for(const item of snapshot.docs){
      const data=item.data();
      if(!Object.hasOwn(data,'senhaPainel'))continue;
      batch.update(item.ref,{senhaPainel:FieldValue.delete()});n++;count++;
      if(n>=400){await batch.commit();batch=db.batch();n=0}
    }
    if(n)await batch.commit();
  }
  console.log('Campos de senha legados removidos:',count);
}
main().catch(e=>{console.error('Limpeza de campos legados falhou:',e.message);process.exitCode=1});
