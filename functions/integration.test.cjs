const {test}=require('node:test');const assert=require('node:assert/strict');
if(!process.env.FIRESTORE_EMULATOR_HOST||!process.env.FIREBASE_AUTH_EMULATOR_HOST)throw Error('Execute somente nos emuladores Firestore e Auth.');
process.env.GCLOUD_PROJECT='demo-tocou-chegou';process.env.ROUTES_API_KEY='';
const {getFirestore,Timestamp}=require('firebase-admin/firestore');
const f=require('./index.cjs'),db=getFirestore();
const req=(uid,data={},admin=false,email)=>({auth:{uid,token:{...(admin?{admin:true}:{}),...(email?{email}:{})}},data});
test('server enforces quotation, reserve, concurrent acceptance, transition and exactly-once settlement',async()=>{
  const prefix='int-'+Date.now(),store=prefix+'-store',shopUid=prefix+'-shop',adminUid=prefix+'-admin',couriers=[prefix+'-courierA',prefix+'-courierB'];
  const set=(c,i,d)=>db.collection(c).doc(i).set(d);
  await set('acessos',shopUid,{papel:'estabelecimento',ativo:true,entidadeId:store});
  await set('acessos',adminUid,{papel:'adm',ativo:true});
  await set('estabelecimentos',store,{nome:'Teste',endereco:'Rua Teste, 123',cidade:'Teste/SP',ativo:true,financeiroRevisado:true,saldoCentavos:5000,mpConectado:true});
  for(const uid of couriers){await set('acessos',uid,{papel:'motoboy',ativo:true,entidadeId:uid});await set('motoboys',uid,{ativo:true,elegibilidadeVerificada:true,cnhValidade:'2099-01-01',pix:uid+'@example.com'});await set('presencas',uid,{online:true,atualizadoEm:Timestamp.now()})}
  const created=await f.solicitarEntrega.run(req(shopUid,{requestId:'test-request-01',destinos:['Rua Teste, 321']}));
  assert.equal(created.status,'cotacao_pendente');
  await assert.rejects(f.cotarManual.run(req(shopUid,{id:created.id,distanciaMetros:1000})));
  await f.cotarManual.run(req(adminUid,{id:created.id,distanciaMetros:3000},true));
  await Promise.all([f.confirmarEntrega.run(req(shopUid,{id:created.id})),f.confirmarEntrega.run(req(shopUid,{id:created.id}))]);
  const orderRef=db.doc('entregas/'+created.id);const order=(await orderRef.get()).data();
  assert.equal((await db.doc('estabelecimentos/'+store).get()).data().saldoCentavos,5000);assert.equal((await db.doc('entregas/'+created.id).get()).data().fontePagamento,'mercado_pago_loja');
  const attempts=await Promise.allSettled(couriers.map(uid=>f.aceitarEntrega.run(req(uid,{id:created.id}))));
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  const winner=(await orderRef.get()).data().motoboyUid,loser=couriers.find(u=>u!==winner);
  await assert.rejects(f.avancarEntrega.run(req(loser,{id:created.id,status:'coletada'})));
  await assert.rejects(f.avancarEntrega.run(req(winner,{id:created.id,status:'entregue',comprovacao:'OK!'})));
  await f.avancarEntrega.run(req(winner,{id:created.id,status:'coletada'}));
  await f.avancarEntrega.run(req(winner,{id:created.id,status:'em_transporte'}));
  await Promise.all([f.avancarEntrega.run(req(winner,{id:created.id,status:'entregue',comprovacao:'Confirmado'})),f.avancarEntrega.run(req(winner,{id:created.id,status:'entregue',comprovacao:'Confirmado'}))]);
  const fin=(await db.doc('entregasFinanceiro/'+created.id).get()).data();assert.equal(order.repasseCentavos,undefined);assert.equal(order.taxaCentavos,undefined);assert.equal(fin.totalCentavos,order.totalCentavos);assert.equal(fin.taxaCentavos+fin.repasseCentavos,fin.totalCentavos);assert.equal((await db.doc('lancamentos/repasse_'+created.id).get()).data().valorCentavos,fin.repasseCentavos);const view=(await db.doc('entregasMotoboy/'+created.id).get()).data();assert.equal(view.repasseCentavos,fin.repasseCentavos);assert.equal(view.totalCentavos,undefined);assert.equal(view.taxaCentavos,undefined);
  assert.equal((await orderRef.get()).data().status,'entregue');const rep=(await db.doc('repassesMotoboy/'+created.id).get()).data();assert.equal(rep.valorCentavos,fin.repasseCentavos);assert.equal(rep.status,'pendente');assert.equal(rep.motoboyUid,winner);await assert.rejects(f.criarRecargaSaldo.run(req(shopUid,{valorCentavos:10000,metodo:'pix_online',requestId:'recarga-teste-01'})),/Recarga de saldo removida/);await assert.rejects(f.criarRecargaSaldo.run(req(adminUid,{estabelecimentoId:store,valorCentavos:10000,metodo:'pix_online',requestId:'recarga-teste-02'},true)),/Recarga de saldo removida/);await assert.rejects(f.creditar.run(req(adminUid,{id:store,centavos:10000,motivo:'pixrealizado',requestId:'credito-teste-01'},true)),/Crédito manual removido/);await assert.rejects(f.conciliarZero.run(req(adminUid,{id:store,motivo:'conciliar legado'},true)),/somente como histórico/);
  assert.equal((await db.doc('motoboys/'+winner).get()).data().entregaAtualId,undefined);
  const second=await f.solicitarEntrega.run(req(shopUid,{requestId:'test-request-02',destinos:['Rua Teste, 999']}));
  await f.cotarManual.run(req(adminUid,{id:second.id,distanciaMetros:2000},true));await f.confirmarEntrega.run(req(shopUid,{id:second.id}));
  await Promise.all([f.cancelarEntrega.run(req(shopUid,{id:second.id,motivo:'cancelamento teste'})),f.cancelarEntrega.run(req(shopUid,{id:second.id,motivo:'cancelamento teste'}))]);
  assert.equal((await db.doc('estabelecimentos/'+store).get()).data().saldoCentavos,5000);assert.equal((await db.doc('entregas/'+created.id).get()).data().fontePagamento,'mercado_pago_loja');
});
test('admin creates store with CPF/CNPJ login without contact email, rotates password and revokes previous session',async()=>{
  const {getAuth}=require('firebase-admin/auth'),auth=getAuth(),uid='test-admin-'+Date.now(),D=require('./domain.cjs');
  await db.doc('acessos/'+uid).set({papel:'adm',ativo:true});
  const data={nome:'Estabelecimento de teste',documento:'04.252.011/0001-10',celular:'11999999999',endereco:'Rua de teste, 123, São Carlos/SP',responsavel:'Responsável fictício',cidade:'São Carlos/SP',slug:'estabelecimento-teste'};
  const password='Exemplo-T1-Seguro',newPassword='Exemplo-T2-Seguro';
  const adminReq=d=>req(uid,d,true);
  const signIn=async(email,password)=>fetch('http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
  await assert.rejects(f.salvarCadastro.run(req(uid,{tipo:'estabelecimento',dados:data,senha:password})));
  await assert.rejects(f.salvarCadastro.run(adminReq({tipo:'estabelecimento',dados:data,senha:'123'})));
  const out=await f.salvarCadastro.run(adminReq({tipo:'estabelecimento',dados:data,senha:password}));
  assert.ok(out.ok,out.mensagem);
  assert.equal(out.senha,undefined);
  const e=(await db.doc('estabelecimentos/'+out.id).get()).data();
  assert.ok(e.authUid);assert.equal(e.senhaPainel,undefined);assert.equal(e.senha,undefined);assert.equal(e.email,'');assert.equal(e.acessoLogin,'documento');
  const account=await auth.getUser(e.authUid),alias=D.loginEmail(data.documento);
  assert.equal(account.email,alias);
  const {loginIdentifier}=await import('../src/credentials.js');
  assert.equal(await loginIdentifier(data.documento),alias);
  const signInBefore=await signIn(alias,password);assert.equal(signInBefore.ok,true);
  const previousToken=await auth.verifyIdToken((await signInBefore.json()).idToken);
  assert.equal((await db.doc('acessos/'+e.authUid).get()).data().entidadeId,out.id);
  await assert.rejects(f.salvarCadastro.run(adminReq({tipo:'estabelecimento',dados:{...data,email:'duplicado@example.com'}})));
  await assert.rejects(f.definirSenha.run(req(e.authUid,{tipo:'estabelecimento',id:out.id,senha:newPassword})));
  await f.salvarCadastro.run(adminReq({tipo:'estabelecimento',id:out.id,dados:{...data,email:'contato@example.com'}}));
  assert.equal((await auth.getUser(e.authUid)).email,alias);
  await new Promise(r=>setTimeout(r,1100));
  const rotated=await f.definirSenha.run(adminReq({tipo:'estabelecimento',id:out.id,senha:newPassword}));assert.equal(rotated.ok,true);
  assert.equal((await signIn(alias,password)).ok,false);
  assert.equal((await signIn(alias,newPassword)).ok,true);
  await assert.rejects(f.solicitarEntrega.run({auth:{uid:e.authUid,token:previousToken},data:{requestId:'test-old-session',destinos:['Rua fictícia']}}),/Entre novamente/);
  await f.alterarAtivo.run(adminReq({tipo:'estabelecimento',id:out.id,ativo:false}));
  assert.equal((await db.doc('acessos/'+e.authUid).get()).data().ativo,false);
  await assert.rejects(f.definirSenha.run(adminReq({tipo:'estabelecimento',id:out.id,senha:newPassword})));
});
test('migrates an existing email login, disables the old access and preserves store data',async()=>{
  const {getAuth}=require('firebase-admin/auth'),auth=getAuth(),D=require('./domain.cjs'),adminUid='migration-admin-'+Date.now(),id='migration-store-'+Date.now(),uid='migration-user-'+Date.now();
  const email='loja-legada@example.com',oldPassword='Legacy-Senha-123',password='Nova-Senha-123',documento='529.982.247-25';
  await db.doc('acessos/'+adminUid).set({papel:'adm',ativo:true});
  await auth.createUser({uid,email,password:oldPassword});
  await db.doc('acessos/'+uid).set({papel:'estabelecimento',ativo:true,entidadeId:id,email});
  await db.doc('estabelecimentos/'+id).set({nome:'Loja legada',documento,email,celular:'11999999999',endereco:'Rua fictícia',responsavel:'Titular',cidade:'Teste/SP',slug:'loja-legada',ativo:true,authUid:uid,saldoCentavos:4321,financeiroRevisado:true});
  const r=await f.definirSenha.run(req(adminUid,{tipo:'estabelecimento',id,senha:password},true));assert.ok(r.ok);
  const e=(await db.doc('estabelecimentos/'+id).get()).data();
  assert.notEqual(e.authUid,uid);assert.equal(e.saldoCentavos,4321);assert.equal(e.email,email);assert.equal(e.acessoLogin,'documento');
  assert.equal((await auth.getUser(e.authUid)).email,D.loginEmail(documento));
  assert.equal((await auth.getUser(uid)).disabled,true);
  assert.equal((await db.doc('acessos/'+uid).get()).data().ativo,false);
  assert.equal((await db.doc('acessos/'+e.authUid).get()).data().entidadeId,id);
});
test('motoboy entra só com telefone+senha; convite e senha do ADM usam o derivado',async()=>{
  const {getAuth}=require('firebase-admin/auth'),auth=getAuth(),D=require('./domain.cjs'),uid='courier-admin-'+Date.now(),adminReq=d=>req(uid,d,true);
  await db.doc('acessos/'+uid).set({papel:'adm',ativo:true});
  const data={nome:'Entregador teste',cpf:'529.982.247-25',email:'courier-test@example.com',celular:'(16) 97777-6666',cnh:'TESTE',cnhCategoria:'A',cnhValidade:'2099-01-01',placa:'abc-1d23',pix:'courier@example.com',elegibilidadeVerificada:true};
  const privateFile='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const saved=await f.salvarCadastro.run(req(uid,{tipo:'motoboy',dados:data},true));
  for(const tipo of ['fotoPerfil','habilitacao','comprovanteEndereco','documentoVeiculo']){const attachment=await f.enviarAnexoMotoboy.run(adminReq({id:saved.id,tipo,mime:'image/png',base64:privateFile}));assert.equal(attachment.ok,true)}
  const out=await f.emitirConvite.run(adminReq({tipo:'motoboy',id:saved.id}));assert.ok(out.invite,out.mensagem);
  const e=(await db.doc('motoboys/'+out.id).get()).data(),login=D.courierLoginEmail(data.celular);
  assert.equal(e.celular,'5516977776666');assert.equal(e.celularNorm,'5516977776666');assert.equal(e.placa,'ABC1D23');assert.equal(e.acessoLogin,'telefone');
  assert.equal((await auth.getUser(e.authUid)).email,login);
  const {courierLoginIdentifier}=await import('../src/credentials.js');
  assert.equal(await courierLoginIdentifier(data.celular),login);
  const rotated=await f.definirSenha.run(req(uid,{tipo:'motoboy',id:out.id,senha:'Senha-Exemplo-123'},true));assert.ok(rotated.ok);
  assert.equal((await auth.getUser(e.authUid)).email,login);
  const signIn=await fetch('http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:login,password:'Senha-Exemplo-123',returnSecureToken:true})});
  assert.equal(signIn.ok,true);
  // Telefone é credencial única: outro motoboy com o mesmo número é barrado.
  await assert.rejects(f.salvarCadastro.run(adminReq({tipo:'motoboy',dados:{...data,cpf:'390.533.447-05',celular:'+55 16 97777-6666'}})),/telefone já é o login/);
});

test('motoboy de teste: ADM libera acesso sem anexos, regra geral continua exigindo',async()=>{
  const uid='courier-test-flag-'+Date.now(),adminReq=d=>req(uid,d,true);
  await db.doc('acessos/'+uid).set({papel:'adm',ativo:true});
  const base={nome:'Motoboy teste sem anexos',cpf:'111.444.777-35',celular:'16977775555',cnh:'TESTE',cnhCategoria:'A',cnhValidade:'2099-01-01',placa:'ABC1D23',pix:'teste@example.com',elegibilidadeVerificada:true};
  const saved=await f.salvarCadastro.run(adminReq({tipo:'motoboy',dados:base}));
  await assert.rejects(f.definirSenha.run(adminReq({tipo:'motoboy',id:saved.id,senha:'Senha-Exemplo-123'})),/Anexe/);
  const flagged=await f.salvarCadastro.run(adminReq({tipo:'motoboy',id:saved.id,dados:{...base,testeSemAnexos:true}}));
  assert.equal((await db.doc('motoboys/'+flagged.id).get()).data().testeSemAnexos,true);
  const out=await f.definirSenha.run(adminReq({tipo:'motoboy',id:saved.id,senha:'Senha-Exemplo-123'}));
  assert.ok(out.ok);
  assert.ok((await db.doc('motoboys/'+saved.id).get()).data().authUid);
});
test('conta legada por e-mail migra para telefone no 1º acesso, mesmo UID/senha',async()=>{
  const {getAuth}=require('firebase-admin/auth'),auth=getAuth(),D=require('./domain.cjs'),adminUid='legacy-courier-admin-'+Date.now();
  await db.doc('acessos/'+adminUid).set({papel:'adm',ativo:true});
  const id='legacy-courier-'+Date.now(),uid='legacy-courier-user-'+Date.now(),email='motoboy-legado-'+Date.now()+'@example.com',password='Senha-Legada-123';
  await auth.createUser({uid,email,password});
  await db.doc('acessos/'+uid).set({papel:'motoboy',ativo:true,entidadeId:id,email});
  await db.doc('motoboys/'+id).set({nome:'Motoboy legado',cpf:'39053344705',documentoNorm:'39053344705',email,celular:'16966664444',cnh:'TESTE',cnhCategoria:'A',cnhValidade:'2099-01-01',placa:'ABC1234',pix:'legado@example.com',elegibilidadeVerificada:true,testeSemAnexos:true,ativo:true,authUid:uid});
  // Telefone desconhecido: resposta genérica, nada vaza.
  assert.deepEqual(await f.prepararLoginMotoboy.run({data:{telefone:'(16) 90000-0000'}}),{ok:true});
  assert.deepEqual(await f.prepararLoginMotoboy.run({data:{telefone:'(16) 96666-4444'}}),{ok:true});
  const login=D.courierLoginEmail('16966664444');
  assert.equal((await auth.getUser(uid)).email,login);
  const e=(await db.doc('motoboys/'+id).get()).data();
  assert.equal(e.authUid,uid);assert.equal(e.acessoLogin,'telefone');assert.equal(e.celularNorm,'5516966664444');assert.equal(e.email,email);
  assert.equal((await db.doc('acessos/'+uid).get()).data().loginEmail,login);
  const signIn=async(em,pw)=>fetch('http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:em,password:pw,returnSecureToken:true})});
  assert.equal((await signIn(login,password)).ok,true);
  assert.equal((await signIn(email,password)).ok,false);
  // Trocar o telefone no cadastro migra o login junto, senha preservada.
  const dados={nome:'Motoboy legado',cpf:'390.533.447-05',email,celular:'(16) 96666-3333',cnh:'TESTE',cnhCategoria:'A',cnhValidade:'2099-01-01',placa:'ABC-1234',pix:'legado@example.com',elegibilidadeVerificada:true,testeSemAnexos:true};
  const saved=await f.salvarCadastro.run(req(adminUid,{tipo:'motoboy',id,dados},true));
  assert.equal(saved.pendente,undefined,saved.mensagem);
  assert.equal((await auth.getUser(uid)).email,D.courierLoginEmail('16966663333'));
  assert.equal((await signIn(D.courierLoginEmail('16966663333'),password)).ok,true);
});
test('cardápio grátis: restaurante publica sem plano, clientes isolados e saldo de entregas independente',async()=>{
  const M=require('./menu-domain.cjs'),key='menu-'+Date.now(),storeId=key+'-store',otherId=key+'-other',storeUid=key+'-user',otherUid=key+'-other-user',adminUid=key+'-admin';
  const ar=d=>req(adminUid,d,true),sr=d=>req(storeUid,d),other=d=>req(otherUid,d);
  await db.doc('acessos/'+adminUid).set({papel:'adm',ativo:true});
  await db.doc('acessos/'+storeUid).set({papel:'estabelecimento',ativo:true,entidadeId:storeId});
  await db.doc('acessos/'+otherUid).set({papel:'estabelecimento',ativo:true,entidadeId:otherId});
  for(const id of [storeId,otherId])await db.doc('estabelecimentos/'+id).set({nome:'Restaurante teste',ativo:true,producaoAtiva:true,saldoCentavos:5000,financeiroRevisado:true,mpConectado:true,endereco:'Rua fictícia, 1',cidade:'Teste/SP'});
  const menu={nome:'Restaurante teste',slug:key,descricao:'Almoço',cor:'#B64324',contato:'16999999999',cadastroClientes:true,pagamentos:['pix_online','debito_online','cartao_online'],produtos:[{id:'produto-001',nome:'Prato',categoria:'Comida',precoCentavos:2000,ativo:true}],combos:[],promocoes:[]};
  assert.equal((await db.doc('estabelecimentos/'+storeId).get()).data().saldoCentavos,5000);
  const upload=await f.enviarFotoCardapio.run(sr({mime:'image/jpeg',base64:'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDAooorxz1D/9k='}));
  assert.ok(upload.url);const imageResponse=await fetch(upload.url);assert.equal(imageResponse.status,200);assert.equal(imageResponse.headers.get('content-type'),'image/jpeg');
  assert.equal((await fetch(upload.url.split('&token=')[0])).status,403);
  menu.logo=upload.id;
  await assert.rejects(f.salvarCardapio.run(other({dados:{...menu,slug:key+'-outro'},versao:0,publicar:true})),/imagem/i);
  const saved=await f.salvarCardapio.run(sr({dados:menu,versao:0,publicar:true}));assert.equal(saved.versao,1);
  assert.equal((await db.doc('cardapiosPublicos/'+key).get()).data().logoUrl,upload.url);
  await assert.rejects(f.excluirFotoCardapio.run(sr({id:upload.id})),/remova/i);
  await assert.rejects(f.salvarCardapio.run(other({dados:{...menu,logo:''},versao:0,publicar:true})),/link/i);
  const draft=await f.salvarCardapio.run(sr({dados:{...menu,nome:'Rascunho alterado'},versao:1,publicar:false}));assert.equal(draft.versao,2);
  assert.equal((await db.doc('cardapiosPublicos/'+key).get()).data().nome,'Restaurante teste');
  await assert.rejects(f.salvarCardapio.run(sr({dados:menu,versao:1,publicar:true})),/mudou/i);
  const customer={nome:'Cliente teste',tipoContato:'telefone',contato:'16988888888',formaPagamento:'pix',enderecos:[{logradouro:'Rua teste',numero:'1',bairro:'Centro',cidade:'Teste',uf:'SP'}]};
  const publicReq={data:{slug:key,...customer,aceite:true,marketing:true},rawRequest:{ip:'127.0.0.9'}};
  await f.cadastrarClientePublico.run(publicReq);await f.cadastrarClientePublico.run({...publicReq,data:{...publicReq.data,nome:'Outra pessoa'}});
  const cid=M.customerId(storeId,M.customer(customer)),cr=db.doc('clientesCardapio/'+cid),c=(await cr.get()).data();assert.equal(c.nome,'Cliente teste');assert.equal(c.status,'pendente');assert.equal(c.marketingAutorizado,false);
  assert.equal((await db.doc('cardapioMetricas/'+storeId).get()).data().total,1);
  await assert.rejects(f.salvarClienteCardapio.run(other({id:cid,dados:customer,status:'confirmado',confirmacao:true})),/não encontrado/i);
  await assert.rejects(f.salvarClienteCardapio.run(sr({id:cid,dados:customer,status:'confirmado'})),/titularidade/i);
  await f.salvarClienteCardapio.run(sr({id:cid,dados:customer,status:'confirmado',confirmacao:true,marketing:true,consentimentoMarketing:true}));
  assert.equal((await db.doc('cardapioMetricas/'+storeId).get()).data().confirmados,1);assert.equal((await db.doc('cardapioMetricas/'+storeId).get()).data().marketing,1);
  assert.equal((await db.doc('cardapiosPublicos/'+key).get()).data().gratuito,true);
  await f.excluirClienteCardapio.run(sr({id:cid}));assert.equal((await cr.get()).exists,false);assert.equal((await db.doc('cardapioMetricas/'+storeId).get()).data().total,0);
  await f.salvarCardapio.run(sr({dados:{...menu,logo:''},versao:2,publicar:true}));
  await f.excluirFotoCardapio.run(sr({id:upload.id}));
  await f.despublicarCardapio.run(sr({}));
  assert.equal((await db.doc('cardapiosPublicos/'+key).get()).data().publicado,false);
  await db.doc('estabelecimentos/'+storeId).update({saldoCentavos:0,mpConectado:false});
  await assert.rejects(f.solicitarEntrega.run(sr({requestId:'no-saldo-001',destinos:['Rua fictícia, 2']})),/Mercado Pago/i);
  await db.doc('estabelecimentos/'+storeId).update({saldoCentavos:0,mpConectado:true});
  const out=await f.solicitarEntrega.run(sr({requestId:'multi-item-001',destinos:['Rua fictícia, 2','Rua fictícia, 3'],volumesPorDestino:[{quantidade:2,descricao:'Duas refeições'},{quantidade:3,descricao:'Três refeições'}]}));
  const order=(await db.doc('entregas/'+out.id).get()).data();assert.equal(order.totalVolumes,5);
  await f.cotarManual.run(ar({id:out.id,distanciaMetros:2000}));await f.confirmarEntrega.run(sr({id:out.id}));
  assert.equal((await db.doc('ofertas/'+out.id).get()).data().totalVolumes,5);
});
test('pedido público: carrinho, cliente salvo, taxa 2,99 e aceite da loja',async()=>{
  const key='pedido-'+Date.now(),storeId=key+'-store',storeUid=key+'-user';
  await db.doc('acessos/'+storeUid).set({papel:'estabelecimento',ativo:true,entidadeId:storeId});
  await db.doc('estabelecimentos/'+storeId).set({nome:'Loja pedido',ativo:true,producaoAtiva:true,endereco:'Rua A, 1',cidade:'São Carlos/SP',saldoCentavos:5000,financeiroRevisado:true,mpConectado:true});
  await db.doc('cardapiosPublicos/'+key).set({nome:'Loja pedido',slug:key,estabelecimentoId:storeId,publicado:true,pagamentos:['pix_online','debito_online','cartao_online'],produtos:[{id:'produto-001',nome:'Prato',categoria:'Comida',precoCentavos:2000,imagemUrl:''}],combos:[],promocoes:[]});
  await db.doc('config/pagamentoOnline').set({ativo:true,gateway:'mercadopago',pixBps:99,debitoBps:199,cartaoBps:398});
  // Cerca em polígono (sem lat/lng direto) + endereço salvo com coordenadas:
  // cotação usa o centro do polígono quando Routes está indisponível.
  await db.doc('estabelecimentos/'+storeId).update({cerca:{tipo:'poligono',pontos:[{lat:-22.0175,lng:-47.8908},{lat:-22.0175,lng:-47.8808},{lat:-22.0075,lng:-47.8908}]}});
  const quote=await f.cotarPedidoPublico.run({data:{slug:key,tipoEntrega:'entrega',endereco:{texto:'Rua das Flores, São Carlos - SP',numero:'100',bairro:'Centro',cidade:'São Carlos',uf:'SP',lat:-22.0125,lng:-47.8875}},rawRequest:{ip:'127.0.0.11'}});
  assert.ok(quote.taxaEntregaCentavos>0);assert.ok(quote.distanciaMetros>0);assert.equal(quote.origemCotacao,'distancia_aproximada');
  const data={slug:key,requestId:'pedido-req-001',itens:[{tipo:'produto',id:'produto-001',quantidade:2}],tipoEntrega:'retirada',cliente:{nome:'Cliente Completo',celular:'(16) 98888-7777'},formaPagamento:'pix_online',aceite:true};
  const out=await f.criarPedidoPublico.run({data,rawRequest:{ip:'127.0.0.10'}});
  assert.equal(out.totalCentavos,4000+299);
  const again=await f.criarPedidoPublico.run({data,rawRequest:{ip:'127.0.0.10'}});assert.equal(again.id,out.id);
  const p=(await db.doc('pedidos/'+out.id).get()).data();assert.equal(p.status,'novo');assert.equal(p.pagamentoDiretoRestaurante,false);await assert.rejects(f.criarPedidoPublico.run({data:{...data,requestId:'pedido-direto',formaPagamento:'dinheiro'},rawRequest:{ip:'127.0.0.10'}}),/Mercado Pago/);await db.doc('pedidos/'+out.id).update({pagamentoOnline:{status:'pago'}});
  const fin=(await db.doc('pedidosFinanceiro/'+out.id).get()).data();assert.equal(fin.taxaPedidoCentavos,299);
  const clientes=await db.collection('clientesCardapio').where('estabelecimentoId','==',storeId).get();assert.equal(clientes.size,1);assert.equal(clientes.docs[0].data().nome,'Cliente Completo');
  await assert.rejects(f.criarPedidoPublico.run({data:{...data,requestId:'pedido-req-002',formaPagamento:'credito'},rawRequest:{ip:'127.0.0.10'}}),/Mercado Pago/);
  const status=await f.consultarPedidoPublico.run({data:{slug:key,id:out.id,celular:'16988887777'}});assert.equal(status.status,'novo');
  await f.atualizarPedido.run(req(storeUid,{id:out.id,status:'aceito'}));
  assert.equal((await db.doc('pedidos/'+out.id).get()).data().status,'aceito');
  const charge=(await db.doc('cobrancasPlataforma/pedido_'+out.id).get()).data();
  assert.equal(charge.totalCentavos,299);assert.equal(charge.status,'paga_gateway');
  const adminUid=key+'-admin';await db.doc('acessos/'+adminUid).set({papel:'adm',ativo:true});
  await assert.rejects(f.fecharCobrancas.run(req(adminUid,{estabelecimentoId:storeId,periodo:charge.periodo},true)),/Nenhuma cobrança aberta/);
  const gwOn=await f.salvarPagamentoOnline.run(req(adminUid,{ativo:true,gateway:'mercadopago',pixBps:99,debitoBps:199,cartaoBps:398,pixFixoCentavos:215,cartaoFixoCentavos:0,repassarTaxaGateway:true,carteiraPlataforma:''},true));
  assert.equal(gwOn.ativo,true);assert.equal((await db.doc('config/pagamentoOnline').get()).data().ativo,true);
  await f.salvarPagamentoOnline.run(req(adminUid,{ativo:false,gateway:'mercadopago',pixBps:99,debitoBps:199,cartaoBps:398,pixFixoCentavos:215,cartaoFixoCentavos:0,repassarTaxaGateway:true,carteiraPlataforma:''},true));
  assert.equal((await db.doc('config/pagamentoOnline').get()).data().ativo,false);
  await assert.rejects(f.criarPagamentoOnline.run({data:{pedidoId:out.id,celular:'16988887777',metodo:'pix_online'}}),/desligado/i);
});

test('adversário: outra loja, pedidoId falso, preço adulterado e consulta alheia são barrados',async()=>{
  const key='adv-'+Date.now(),storeId=key+'-store',otherId=key+'-other',storeUid=key+'-user',otherUid=key+'-other-user';
  await db.doc('acessos/'+storeUid).set({papel:'estabelecimento',ativo:true,entidadeId:storeId});
  await db.doc('acessos/'+otherUid).set({papel:'estabelecimento',ativo:true,entidadeId:otherId});
  for(const id of [storeId,otherId])await db.doc('estabelecimentos/'+id).set({nome:'Loja adv',ativo:true,producaoAtiva:true,endereco:'Rua A, 1',cidade:'São Carlos/SP',saldoCentavos:9000,financeiroRevisado:true,mpConectado:true});
  await db.doc('cardapiosPublicos/'+key).set({nome:'Loja adv',slug:key,estabelecimentoId:storeId,publicado:true,pagamentos:['pix_online','debito_online','cartao_online'],produtos:[{id:'produto-001',nome:'Prato',categoria:'Comida',precoCentavos:2000,imagemUrl:''}],combos:[],promocoes:[]});
  // Cliente tenta adulterar preço pelo F12: servidor recalcula pelo cardápio.
  await db.doc('config/pagamentoOnline').set({ativo:true,gateway:'mercadopago',pixBps:99,debitoBps:199,cartaoBps:398});
  const data={slug:key,requestId:'adv-req-0001',itens:[{tipo:'produto',id:'produto-001',quantidade:1,precoCentavos:1}],tipoEntrega:'retirada',cliente:{nome:'Cliente Completo',celular:'(16) 97777-6666'},formaPagamento:'pix_online',aceite:true,totalCentavos:1};
  const out=await f.criarPedidoPublico.run({data,rawRequest:{ip:'127.0.0.11'}});
  assert.equal(out.totalCentavos,2000+299);
  // Reuso do requestId por outro celular não vaza o pedido.
  await assert.rejects(f.criarPedidoPublico.run({data:{...data,cliente:{nome:'Outra Pessoa',celular:'(16) 96666-5555'}},rawRequest:{ip:'127.0.0.12'}}),/não encontrado/i);
  await assert.rejects(f.consultarPedidoPublico.run({data:{slug:key,id:out.id,celular:'16966665555'},rawRequest:{ip:'127.0.0.12'}}),/não encontrado/i);
  // Outra loja não aceita o pedido alheio.
  await assert.rejects(f.atualizarPedido.run(req(otherUid,{id:out.id,status:'aceito'})),/não autorizado/i);
  // pedidoId falso não foge da taxa da plataforma; pedido ainda não aceito também não.
  await assert.rejects(f.solicitarEntrega.run(req(storeUid,{requestId:'adv-ent-0001',destinos:['Rua B, 2'],pedidoId:'pedido-falso-1'})),/não autorizado/i);
  await assert.rejects(f.solicitarEntrega.run(req(storeUid,{requestId:'adv-ent-0002',destinos:['Rua B, 2'],pedidoId:out.id})),/não autorizado/i);
  // Loja suspensa perde as funções mesmo com acesso ativo.
  await db.doc('estabelecimentos/'+otherId).update({ativo:false});
  await assert.rejects(f.solicitarEntrega.run(req(otherUid,{requestId:'adv-ent-0003',destinos:['Rua B, 2']})),/suspenso|inativo/i);
  // Upload disfarçado é barrado pela assinatura.
  await assert.rejects(f.enviarFotoCardapio.run(req(storeUid,{mime:'image/jpeg',base64:Buffer.from('<script>alert(1)</script>').toString('base64')})),/imagem/i);
});

test('entrega própria: taxa da loja + R$1, motoboy sem valor e cobrança 2,99+1',async()=>{
  const key='prop-'+Date.now(),storeId=key+'-store',storeUid=key+'-user';
  await db.doc('acessos/'+storeUid).set({papel:'estabelecimento',ativo:true,entidadeId:storeId});
  await db.doc('estabelecimentos/'+storeId).set({nome:'Loja própria',ativo:true,producaoAtiva:true,endereco:'Rua A, 1',cidade:'São Carlos/SP',saldoCentavos:0,financeiroRevisado:true,entregaPropria:{ativa:true,taxaMinimaCentavos:500,porKmCentavos:200},cerca:{lat:-22,lng:-47.89},mpConectado:true});
  await db.doc('cardapiosPublicos/'+key).set({nome:'Loja própria',slug:key,estabelecimentoId:storeId,publicado:true,pagamentos:['pix_online','debito_online','cartao_online'],produtos:[{id:'produto-001',nome:'Prato',categoria:'Comida',precoCentavos:2000,imagemUrl:''}],combos:[],promocoes:[]});
  await db.doc('config/pagamentoOnline').set({ativo:true,gateway:'mercadopago',pixBps:99,debitoBps:199,cartaoBps:398});
  const enderecoProprio={texto:'Rua Bairro Teste',numero:'10',lat:-22.03,lng:-47.89};
  const cotacao=await f.cotarPedidoPublico.run({data:{slug:key,tipoEntrega:'entrega',endereco:enderecoProprio},rawRequest:{ip:'127.0.0.20'}});
  const taxaLojaEsperada=Math.max(500,Math.round(cotacao.distanciaMetros*200/1000));
  assert(taxaLojaEsperada>500);assert.equal(cotacao.taxaEntregaCentavos,taxaLojaEsperada+100);
  const out=await f.criarPedidoPublico.run({data:{slug:key,requestId:'prop-req-0001',itens:[{tipo:'produto',id:'produto-001',quantidade:1}],tipoEntrega:'entrega',endereco:enderecoProprio,cliente:{nome:'Cliente Completo',celular:'(16) 98888-1111'},formaPagamento:'pix_online',aceite:true},rawRequest:{ip:'127.0.0.20'}});
  assert.equal(out.taxaEntregaCentavos,taxaLojaEsperada+100);assert.equal(out.totalCentavos,2000+taxaLojaEsperada+100+299);
  await db.doc('pedidos/'+out.id).update({pagamentoOnline:{status:'pago'}});
  await f.atualizarPedido.run(req(storeUid,{id:out.id,status:'aceito'}));
  assert.equal((await db.doc('cobrancasPlataforma/pedido_'+out.id).get()).data().totalCentavos,299+100);
  const cad=await f.cadastrarMotoboyProprio.run(req(storeUid,{nome:'Motoboy da Loja',celular:'(16) 98888-2222',cpf:'390.533.447-05',placa:'abc-1d23',senha:'senha-forte-123'}));
  const atrib=await f.atribuirMotoboyProprio.run(req(storeUid,{pedidoId:out.id,motoboyProprioId:cad.id}));
  const view=(await db.doc('entregasMotoboy/'+atrib.id).get()).data();
  assert.equal(view.propria,true);assert.equal(view.repasseCentavos,null);assert.equal(view.totalCentavos,undefined);
  const m=(await db.doc('motoboysProprios/'+cad.id).get()).data();
  assert.equal(m.celularNorm,'5516988882222');assert.equal(m.cpf,'39053344705');assert.equal(m.placa,'ABC1D23');assert.equal(m.email,'');assert.equal(m.acessoLogin,'telefone');
  const {getAuth}=require('firebase-admin/auth'),D=require('./domain.cjs');
  assert.equal((await getAuth().getUser(m.authUid)).email,D.courierLoginEmail('16988882222'));
  await assert.rejects(f.cadastrarMotoboyProprio.run(req(storeUid,{nome:'Outro',celular:'+5516988882222',senha:'senha-forte-456'})),/telefone/);
  const mReq=d=>req(m.authUid,d,false,D.courierLoginEmail('16988882222'));
  await f.avancarEntrega.run(mReq({id:atrib.id,status:'coletada'}));
  await f.avancarEntrega.run(mReq({id:atrib.id,status:'em_transporte'}));
  assert.equal((await db.doc('pedidos/'+out.id).get()).data().status,'saiu_para_entrega');
  await assert.rejects(f.avancarEntrega.run(mReq({id:atrib.id,status:'entregue',comprovacao:'Entregue ao cliente'})),/PIN/);
  await f.avancarEntrega.run(mReq({id:atrib.id,status:'entregue',comprovacao:'Entregue ao cliente',codigoEntrega:out.codigoEntrega}));
  assert.equal((await db.doc('pedidos/'+out.id).get()).data().status,'entregue');
  assert.equal((await db.doc('lancamentos/repasse_'+atrib.id).get()).exists,false);
  // Entrega própria avulsa: só monitoramento, cobrança de R$1, sem repasse
  // e sem exigir Mercado Pago conectado da loja.
  await db.doc('estabelecimentos/'+storeId).update({mpConectado:false});
  const avulsa=await f.criarEntregaPropria.run(req(storeUid,{requestId:'prop-avulsa-0001',motoboyProprioId:cad.id,destinos:['Rua C, 30'],detalhesDestinos:[{numero:'30',complemento:'',lat:-22.01,lng:-47.89}],volumesPorDestino:[{quantidade:1,descricao:'Encomenda'}],observacoes:'Monitorar'}));
  assert.equal(avulsa.taxaCentavos,100);
  const avulsaView=(await db.doc('entregasMotoboy/'+avulsa.id).get()).data();
  assert.equal(avulsaView.propria,true);assert.equal(avulsaView.repasseCentavos,null);assert.equal(avulsaView.totalCentavos,undefined);
  assert.equal((await db.doc('cobrancasPlataforma/entrega_'+avulsa.id).get()).data().totalCentavos,100);
  assert.equal((await db.doc('entregasFinanceiro/'+avulsa.id).get()).data().repasseCentavos,0);
  const avulsaRetry=await f.criarEntregaPropria.run(req(storeUid,{requestId:'prop-avulsa-0001',motoboyProprioId:cad.id,destinos:['Rua C, 30']}));
  assert.equal(avulsaRetry.id,avulsa.id);
  await f.avancarEntrega.run(mReq({id:avulsa.id,status:'coletada'}));
  await f.avancarEntrega.run(mReq({id:avulsa.id,status:'em_transporte'}));
  await f.avancarEntrega.run(mReq({id:avulsa.id,status:'entregue',comprovacao:'Entregue ao cliente'}));
  assert.equal((await db.doc('lancamentos/repasse_'+avulsa.id).get()).exists,false);
  assert.equal((await db.doc('repassesMotoboy/'+avulsa.id).get()).exists,false);
  // Cancelar avulsa antes da coleta cancela a taxa de monitoramento.
  const cancelada=await f.criarEntregaPropria.run(req(storeUid,{requestId:'prop-avulsa-0002',motoboyProprioId:cad.id,destinos:['Rua D, 40']}));
  await f.cancelarEntrega.run(req(storeUid,{id:cancelada.id,motivo:'Cliente desistiu'}));
  assert.equal((await db.doc('cobrancasPlataforma/entrega_'+cancelada.id).get()).data().status,'cancelada');
  assert.equal((await db.doc('motoboysProprios/'+cad.id).get()).data().entregaAtualId,undefined);
  // Edição espelhada pela loja: troca telefone-login/CPF/placa, mesma conta.
  const edited=await f.alterarMotoboyProprio.run(req(storeUid,{id:cad.id,dados:{nome:'Motoboy da Loja',celular:'(16) 98888-1111',email:'contato@example.com',cpf:'390.533.447-05',placa:'XYZ9A87'}}));
  assert.equal(edited.ok,true);assert.equal(edited.pendente,undefined,edited.mensagem);
  const m2=(await db.doc('motoboysProprios/'+cad.id).get()).data();
  assert.equal(m2.celularNorm,'5516988881111');assert.equal(m2.placa,'XYZ9A87');assert.equal(m2.authUid,m.authUid);
  assert.equal((await getAuth().getUser(m.authUid)).email,D.courierLoginEmail('16988881111'));
  const signIn=await fetch('http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:D.courierLoginEmail('16988881111'),password:'senha-forte-123',returnSecureToken:true})});
  assert.equal(signIn.ok,true);
});

test('cupons loja/plataforma, conta cliente e avaliação',async()=>{
  const prefix='fase-'+Date.now(),store=prefix+'-store',shopUid=prefix+'-shop',adminUid=prefix+'-admin';
  const set=(c,i,d)=>db.collection(c).doc(i).set(d);
  await set('acessos',shopUid,{papel:'estabelecimento',ativo:true,entidadeId:store});
  await set('acessos',adminUid,{papel:'adm',ativo:true});
  await set('estabelecimentos',store,{nome:'Loja Fase',endereco:'Rua Teste, 1',cidade:'São Carlos/SP',ativo:true,producaoAtiva:true,slug:'loja-fase-'+prefix.slice(-6),mpConectado:true});
  const slug='loja-fase-'+prefix.slice(-6);
  await set('cardapiosPublicos',slug,{publicado:true,vitrine:true,estabelecimentoId:store,nome:'Loja Fase',slug,pagamentos:['pix_online','debito_online','cartao_online'],produtos:[{id:'prod1234',nome:'Bolo',categoria:'Doces',precoCentavos:1000}],combos:[],promocoes:[]});
  // loja não cria cupom plataforma; cria o dela. ADM cria plataforma.
  await assert.rejects(f.salvarCupom.run(req(shopUid,{cupom:{codigo:'GERAL10',escopo:'plataforma',tipo:'percentual',valor:10}})),/própria loja/);
  await f.salvarCupom.run(req(shopUid,{cupom:{codigo:'LOJA10',escopo:'loja',tipo:'percentual',valor:10,limiteUso:1}}));
  await f.salvarCupom.run(req(adminUid,{cupom:{codigo:'GERAL5',escopo:'plataforma',tipo:'fixo',valorCentavos:500}},true));
  const v=await f.validarCupomPublico.run({data:{slug,codigo:'LOJA10',subtotalCentavos:2000}});
  assert.equal(v.descontoCentavos,200);
  await db.doc('config/pagamentoOnline').set({ativo:true,gateway:'mercadopago',pixBps:99,debitoBps:199,cartaoBps:398});
  const order=await f.criarPedidoPublico.run({data:{slug,requestId:'fase-pedido-01',aceite:true,tipoEntrega:'retirada',formaPagamento:'pix_online',cliente:{nome:'Cliente Teste',celular:'(16) 99999-0001'},itens:[{tipo:'produto',id:'prod1234',quantidade:2}],cupomCodigo:'GERAL5'}});
  assert.equal(order.descontoCentavos,500);assert.equal(order.totalCentavos,2000-500+299);
  await db.doc('pedidos/'+order.id).update({status:'entregue'});
  await f.avaliarPedidoPublico.run({data:{id:order.id,celular:'(16) 99999-0001',nota:5,notaEntrega:4,comentario:'Ótimo'}});
  await assert.rejects(f.avaliarPedidoPublico.run({data:{id:order.id,celular:'(16) 99999-0001',nota:5}}),/já foi avaliado/);
  assert.equal((await db.doc('cardapiosPublicos/'+slug).get()).data().avaliacaoMedia,5);
  const email='cliente-'+prefix+'@example.com';
  // login fácil: não existe -> cria 1ª senha; existe -> pede senha (celular ou CPF)
  assert.equal((await f.verificarAcessoCliente.run({data:{identificador:'(16) 99999-0002'},rawRequest:{ip:'127.0.0.40'}})).existe,false);
  await f.cadastrarContaCliente.run({data:{nome:'Cliente Conta',email,celular:'(16) 99999-0002',cpf:'529.982.247-25',senha:'Senha-Cliente-123',aceite:true}});
  await assert.rejects(f.cadastrarContaCliente.run({data:{nome:'Cliente Conta',email:'outro-'+email,celular:'(16) 99999-0002',senha:'Senha-Cliente-123',aceite:true}}),/já tem conta/);
  await assert.rejects(f.cadastrarContaCliente.run({data:{nome:'Outra Pessoa',celular:'(16) 98888-0003',cpf:'52998224725',senha:'Senha-Cliente-123',aceite:true}}),/já tem conta/);
  const porCelular=await f.verificarAcessoCliente.run({data:{identificador:'16999990002'},rawRequest:{ip:'127.0.0.40'}});
  const porCpf=await f.verificarAcessoCliente.run({data:{identificador:'529.982.247-25'},rawRequest:{ip:'127.0.0.40'}});
  assert.equal(porCelular.existe,true);assert.equal(porCpf.existe,true);
  assert.equal(porCelular.loginEmail,porCpf.loginEmail);
  assert.match(porCpf.loginEmail,/^cliente\.[0-9a-f]{48}@telefone\.tocouchegou\.invalid$/);
  const loginCliente=await fetch('http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:porCpf.loginEmail,password:'Senha-Cliente-123',returnSecureToken:true})});
  assert.equal(loginCliente.status,200);
});

test('produção: loja sem producaoAtiva não recebe pedido; ADM ativa e inativa',async()=>{
  const key='prod-'+Date.now(),storeId=key+'-store',adminUid=key+'-admin';
  await db.doc('acessos/'+adminUid).set({papel:'adm',ativo:true});
  // Loja legada da vitrine: sem o campo producaoAtiva = inativa.
  await db.doc('estabelecimentos/'+storeId).set({nome:'Loja vitrine',ativo:true,endereco:'Rua A, 1',cidade:'São Carlos/SP',saldoCentavos:5000,financeiroRevisado:true,mpConectado:true});
  await db.doc('cardapios/'+storeId).set({slugReservado:key,publicado:true});
  await db.doc('cardapiosPublicos/'+key).set({nome:'Loja vitrine',slug:key,estabelecimentoId:storeId,publicado:true,vitrine:true,pagamentos:['pix_online','debito_online','cartao_online'],produtos:[{id:'produto-001',nome:'Prato',categoria:'Comida',precoCentavos:2000,imagemUrl:''}],combos:[],promocoes:[]});
  await db.doc('config/pagamentoOnline').set({ativo:true,gateway:'mercadopago',pixBps:99,debitoBps:199,cartaoBps:398});
  const data={slug:key,requestId:'prod-req-0001',itens:[{tipo:'produto',id:'produto-001',quantidade:1}],tipoEntrega:'retirada',cliente:{nome:'Cliente Completo',celular:'(16) 98888-3333'},formaPagamento:'pix_online',aceite:true};
  await assert.rejects(f.criarPedidoPublico.run({data,rawRequest:{ip:'127.0.0.30'}}),/ativação/i);
  await assert.rejects(f.cotarPedidoPublico.run({data:{slug:key,tipoEntrega:'retirada'},rawRequest:{ip:'127.0.0.30'}}),/ativação/i);
  assert.equal((await db.collection('pedidos').where('estabelecimentoId','==',storeId).get()).size,0);
  const on=await f.alterarProducaoLoja.run(req(adminUid,{id:storeId,ativo:true},true));
  assert.equal(on.producaoAtiva,true);
  const pub=(await db.doc('cardapiosPublicos/'+key).get()).data();
  assert.equal(pub.producaoAtiva,true);assert.equal(pub.vitrine,true);
  const out=await f.criarPedidoPublico.run({data,rawRequest:{ip:'127.0.0.30'}});
  assert.equal(out.totalCentavos,2000+299);
  await f.alterarProducaoLoja.run(req(adminUid,{id:storeId,ativo:false},true));
  const pub2=(await db.doc('cardapiosPublicos/'+key).get()).data();
  assert.equal(pub2.producaoAtiva,false);assert.equal(pub2.vitrine,false);
  await assert.rejects(f.criarPedidoPublico.run({data:{...data,requestId:'prod-req-0002'},rawRequest:{ip:'127.0.0.30'}}),/ativação/i);
});

test('segurança: PIN da loja, retirada sem PIN, reembolso só solicitado e liberar entregador sem saldo',async()=>{
  const key='sec-'+Date.now(),storeId=key+'-store',storeUid=key+'-user',adminUid=key+'-admin';
  await db.doc('acessos/'+storeUid).set({papel:'estabelecimento',ativo:true,entidadeId:storeId});
  await db.doc('acessos/'+adminUid).set({papel:'adm',ativo:true});
  await db.doc('estabelecimentos/'+storeId).set({nome:'Loja sec',ativo:true,producaoAtiva:true,endereco:'Rua A, 1',cidade:'São Carlos/SP',saldoCentavos:0,financeiroRevisado:true,mpConectado:true});
  const mk=async(id,extra)=>db.doc('pedidos/'+id).set({estabelecimentoId:storeId,slug:key,cliente:{nome:'Cliente Completo',celular:'5516988887777'},itens:[],totalCentavos:2299,taxaPedidoCentavos:299,formaPagamento:'pix_online',codigoEntrega:'4321',status:'saiu_para_entrega',pagamentoOnline:{status:'pago'},...extra});
  await mk(key+'-entrega',{tipoEntrega:'entrega'});
  await assert.rejects(f.atualizarPedido.run(req(storeUid,{id:key+'-entrega',status:'entregue'})),/PIN/);
  await assert.rejects(f.atualizarPedido.run(req(storeUid,{id:key+'-entrega',status:'entregue',codigoEntrega:'0000'})),/PIN/);
  await f.atualizarPedido.run(req(storeUid,{id:key+'-entrega',status:'entregue',codigoEntrega:'4321'}));
  await mk(key+'-retirada',{tipoEntrega:'retirada',status:'pronto'});
  await f.atualizarPedido.run(req(storeUid,{id:key+'-retirada',status:'entregue'})); // retirada: fluxo distinto, sem PIN de entrega
  await mk(key+'-cancelar',{tipoEntrega:'entrega',status:'aceito'});
  await f.atualizarPedido.run(req(storeUid,{id:key+'-cancelar',status:'cancelado'}));
  assert.equal((await db.doc('pedidos/'+key+'-cancelar').get()).data().pagamentoOnline.status,'reembolso_solicitado');
  assert.equal((await db.doc('reembolsos/'+key+'-cancelar').get()).data().status,'solicitado');
  // Entrega aceita SEM saldo reservado: cancelar libera o motoboy da plataforma.
  const motoId=key+'-moto';
  await db.doc('motoboys/'+motoId).set({ativo:true,entregaAtualId:key+'-corrida'});
  await db.doc('entregas/'+key+'-corrida').set({estabelecimentoId:storeId,status:'aceita',motoboyId:motoId,motoboyUid:motoId,saldoReservadoCentavos:0,coleta:'Rua A',destinos:['Rua B'],criadoEm:Timestamp.now()});
  await f.cancelarEntrega.run(req(adminUid,{id:key+'-corrida',motivo:'cancelamento teste'},true));
  assert.equal((await db.doc('motoboys/'+motoId).get()).data().entregaAtualId,undefined);
  assert.equal((await db.doc('entregas/'+key+'-corrida').get()).data().status,'cancelada');
});
test('loja edita os próprios dados/endereço/ícone; outra loja e documento/slug ficam barrados',async()=>{
  const prefix='minha-loja-'+Date.now(),store=prefix+'-store',outra=prefix+'-outra',shopUid=prefix+'-shop',adminUid=prefix+'-admin';
  const set=(c,i,d)=>db.collection(c).doc(i).set(d);
  await set('acessos',shopUid,{papel:'estabelecimento',ativo:true,entidadeId:store});
  await set('acessos',adminUid,{papel:'adm',ativo:true});
  await set('estabelecimentos',store,{nome:'Loja Antes',documento:'04252011000110',documentoNorm:'04252011000110',slug:prefix,celular:'5516999999999',endereco:'Rua A, 1',responsavel:'Resp',cidade:'São Carlos/SP',cerca:{tipo:'circulo',lat:-22.01,lng:-47.89,raio:300},ativo:true,producaoAtiva:true});
  await set('estabelecimentos',outra,{nome:'Outra',documentoNorm:'52998224725',slug:prefix+'-x',celular:'5516988888888',endereco:'Rua B, 2',responsavel:'Resp',cidade:'Araraquara/SP',ativo:true});
  await set('cardapios',store,{slugReservado:prefix});
  await set('vitrinePublica',prefix,{slug:prefix,cidade:'São Carlos/SP',completo:true});
  const dados={nome:'Loja Depois',responsavel:'Resp Novo',celular:'(16) 97777-7777',email:'loja@example.com',endereco:'Rua Nova, 456, Araraquara/SP',cidade:'Araraquara/SP',cerca:{tipo:'circulo',lat:-21.79,lng:-48.17,raio:500},documento:'52998224725',slug:'slug-roubado',producaoAtiva:false,estabelecimentoId:outra};
  const r=await f.salvarMinhaLoja.run(req(shopUid,dados));assert.equal(r.ok,true);
  const e=(await db.doc('estabelecimentos/'+store).get()).data();
  assert.equal(e.nome,'Loja Depois');assert.equal(e.endereco,'Rua Nova, 456, Araraquara/SP');assert.equal(e.cidade,'Araraquara/SP');
  assert.deepEqual(e.cerca,{tipo:'circulo',lat:-21.79,lng:-48.17,raio:500});
  assert.equal(e.documentoNorm,'04252011000110');assert.equal(e.slug,prefix);assert.equal(e.producaoAtiva,true);
  assert.equal((await db.doc('estabelecimentos/'+outra).get()).data().nome,'Outra');
  assert.equal((await db.doc('vitrinePublica/'+prefix).get()).data().cidade,'Araraquara/SP');
  await assert.rejects(f.salvarMinhaLoja.run(req(shopUid,{...dados,cerca:{tipo:'circulo',lat:999,lng:0,raio:300}})),/Coordenadas inválidas/);
  const adm=await f.salvarMinhaLoja.run(req(adminUid,{...dados,estabelecimentoId:outra,nome:'Outra Editada'},true));assert.equal(adm.ok,true);
  assert.equal((await db.doc('estabelecimentos/'+outra).get()).data().nome,'Outra Editada');
});
