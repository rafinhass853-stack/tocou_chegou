import test from 'node:test';import assert from 'node:assert/strict';
import {loginContextForPath,canUseLoginContext,logoutPathForAccess,personNameForAccess,sessionContextForPath} from './accessRoutes.js';
import {shouldShowCustomerRegistration,deliveryAddressReady,deliveryQuoteSignature} from './checkoutQuote.js';
test('login só slug ADM e slug loja',()=>{
 assert.deepEqual(loginContextForPath('/portalsecretoadm'),{tipo:'adm'});
 assert.deepEqual(loginContextForPath('/entrar/confeitaria-da-bi'),{tipo:'estabelecimento',slug:'confeitaria-da-bi'});
 for(const p of ['/admin','/entrar','/loja','/portalsecretoadm/extra','/entrar/../admin','/entrar/UPPER','/entrar/a'])assert.equal(loginContextForPath(p),null,p);
});
test('contexto rejeita papel e loja errados',()=>{
 const adm={papel:'adm',ativo:true},loja={papel:'estabelecimento',ativo:true};
 assert.equal(canUseLoginContext({tipo:'adm'},adm),true);
 assert.equal(canUseLoginContext({tipo:'adm'},loja,'x-loja'),false);
 assert.equal(canUseLoginContext({tipo:'estabelecimento',slug:'minha-loja'},loja,'minha-loja'),true);
 assert.equal(canUseLoginContext({tipo:'estabelecimento',slug:'outra-loja'},loja,'minha-loja'),false);
 assert.equal(canUseLoginContext({tipo:'estabelecimento',slug:'minha-loja'},adm),false);
});
test('logout volta para a tela de login de cada papel',()=>{
 assert.equal(logoutPathForAccess({papel:'adm'}),'/portalsecretoadm');
 assert.equal(logoutPathForAccess({papel:'estabelecimento'},'confeitaria-da-bi'),'/entrar/confeitaria-da-bi');
 assert.equal(logoutPathForAccess({papel:'estabelecimento'}),'/');
 assert.equal(logoutPathForAccess({papel:'estabelecimento'},'Slug Inválido'),'/');
 assert.equal(logoutPathForAccess({papel:'motoboy'}),'/motoboy');
 assert.equal(logoutPathForAccess({papel:'motoboy_proprio'}),'/motoboy');
 assert.equal(logoutPathForAccess({papel:'cliente'}),'/cliente');
 assert.equal(logoutPathForAccess({papel:'garcom'}),'/garcom');
 assert.equal(logoutPathForAccess(null),'/');
});
test('painel ADM mostra o nome de quem está logado',()=>{
 assert.equal(personNameForAccess({papel:'adm',nome:'Valter',email:'valter@tocouchegou.com'}),'Valter');
 assert.equal(personNameForAccess({papel:'adm',nome:'Administrador',email:'rafael@tocouchegou.com'}),'Rafael');
 assert.equal(personNameForAccess({papel:'adm',nome:'ADM'},{displayName:'Rafael Silva',email:'rafael@tocouchegou.com'}),'Rafael Silva');
 assert.equal(personNameForAccess({papel:'adm',email:'maria.clara@tocouchegou.com'}),'Maria Clara');
 assert.equal(personNameForAccess({papel:'estabelecimento',nome:'Confeitaria da Bi'}),'Confeitaria da Bi');
 assert.equal(personNameForAccess(null,null),'Usuário');
});
test('cada papel tem contexto de sessão distinto',()=>{
 assert.equal(sessionContextForPath('/portalsecretoadm'),'adm');
 assert.equal(sessionContextForPath('/admin'),'adm');
 assert.equal(sessionContextForPath('/admin/financeiro'),'adm');
 assert.equal(sessionContextForPath('/entrar/confeitaria-da-bi'),'estabelecimento');
 assert.equal(sessionContextForPath('/loja/pedidos'),'estabelecimento');
 assert.equal(sessionContextForPath('/motoboy'),'motoboy');
 assert.equal(sessionContextForPath('/cliente'),'cliente');
 assert.equal(sessionContextForPath('/garcom'),'garcom');
 assert.equal(sessionContextForPath('/cardapio/confeitaria-da-bi'),'cliente');
 assert.equal(sessionContextForPath('/'),'publico');
 assert.equal(sessionContextForPath('/administrativo'),'publico');
 assert.equal(sessionContextForPath('/motoboyx'),'publico');
});

test('cardápio não pede cadastro de novo para cliente logado',()=>{
 const base={producaoAtiva:true,preview:false,cadastroClientes:true};
 assert.equal(shouldShowCustomerRegistration({...base,access:{papel:'cliente',ativo:true}}),false);
 assert.equal(shouldShowCustomerRegistration({...base,access:null}),true);
 assert.equal(shouldShowCustomerRegistration({...base,access:{papel:'adm',ativo:true}}),true);
});
test('cotação de entrega exige endereço com número e não repete assinatura',()=>{
 assert.equal(deliveryAddressReady({texto:'Rua A',numero:''}),false);
 assert.equal(deliveryAddressReady({texto:'Rua das Flores',numero:'10'}),true);
 const a={texto:'Rua das Flores',numero:'10',lat:-22,lng:-47.9};
 assert.equal(deliveryQuoteSignature('loja','entrega',a),deliveryQuoteSignature('loja','entrega',{...a}));
 assert.notEqual(deliveryQuoteSignature('loja','entrega',a),deliveryQuoteSignature('loja','entrega',{...a,numero:'11'}));
});
