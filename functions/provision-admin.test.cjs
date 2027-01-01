const {test}=require('node:test');const assert=require('node:assert/strict');
const {evaluateProvision,parseArgs,provisionAdmin}=require('./provision-admin.cjs');
const user={uid:'uid-teste',email:'socio@example.com',displayName:'Sócio',disabled:false,customClaims:{}};

test('provisiona conta nova sem acesso existente',()=>{
  assert.equal(evaluateProvision({user,existingAccess:null}).action,'provision');
});
test('idempotente: ADM ativo com claim não regrava',()=>{
  const u={...user,customClaims:{admin:true}};
  assert.equal(evaluateProvision({user:u,existingAccess:{papel:'adm',ativo:true}}).action,'already');
});
test('completa ADM sem claim ou inativo',()=>{
  assert.equal(evaluateProvision({user,existingAccess:{papel:'adm',ativo:true}}).action,'provision');
  const u={...user,customClaims:{admin:true}};
  assert.equal(evaluateProvision({user:u,existingAccess:{papel:'adm',ativo:false}}).action,'provision');
});
test('recusa converter outro papel em ADM',()=>{
  for(const papel of ['estabelecimento','motoboy','motoboy_proprio','cliente'])
    assert.equal(evaluateProvision({user,existingAccess:{papel,ativo:true,entidadeId:'x'}}).action,'refuse',papel);
});
test('recusa conta desativada, sem e-mail ou inexistente',()=>{
  assert.equal(evaluateProvision({user:{...user,disabled:true},existingAccess:null}).action,'refuse');
  assert.equal(evaluateProvision({user:{...user,email:null},existingAccess:null}).action,'refuse');
  assert.equal(evaluateProvision({user:null,existingAccess:null}).action,'refuse');
});
test('parseArgs: dry-run é o padrão, --apply explícito, UID obrigatório e válido',()=>{
  assert.deepEqual(parseArgs(['--uid=abc123'],{}),{uid:'abc123',nome:'',apply:false});
  assert.equal(parseArgs(['--uid=abc123','--apply','--nome=Valter'],{}).apply,true);
  assert.equal(parseArgs([],{PROVISION_ADMIN_UID:'env123'}).uid,'env123');
  assert.throws(()=>parseArgs([],{}));
  assert.throws(()=>parseArgs(['--uid=../etc'],{}));
  assert.throws(()=>parseArgs(['--uid=abc','--force'],{}));
});
test('provisionAdmin grava acesso+auditoria+claim e recusa outro papel sem gravar',async()=>{
  const writes=[];let access=null,claims={};
  const db={doc:()=>({get:async()=>({data:()=>access})}),collection:()=>({doc:()=>({})}),
    runTransaction:async fn=>fn({get:async()=>({data:()=>access}),set:(ref,data)=>{writes.push(data);if(data.papel)access=data}})};
  const auth={getUser:async()=>({...user,customClaims:claims}),setCustomUserClaims:async(uid,c)=>{claims=c}};
  const opts={auth,db,uid:user.uid,nome:'Valter',actor:'teste',serverTimestamp:()=>'ts',log:()=>{}};
  assert.equal((await provisionAdmin(opts)).action,'provisioned');
  assert.equal(access.papel,'adm');assert.equal(access.ativo,true);assert.equal(claims.admin,true);
  assert.ok(writes.some(w=>w.acao==='provisionar_adm'));
  assert.equal((await provisionAdmin(opts)).action,'already');
  access={papel:'cliente',ativo:true};const before=writes.length;
  await assert.rejects(()=>provisionAdmin(opts),/recusado/);
  assert.equal(writes.length,before);
});
