const test=require('node:test'),assert=require('node:assert');
const S=require('./order-state.cjs');
test('transições válidas e regressões barradas',()=>{
  assert.ok(S.canTransition('novo','aceito','estabelecimento'));
  assert.ok(!S.canTransition('entregue','preparando','adm'));
  assert.ok(!S.canTransition('pronto','novo','adm'));
  assert.ok(!S.canTransition('novo','entregue','adm'));
  assert.ok(S.canTransition('aceito','aceito','adm'));
});
test('papel por transição',()=>{
  assert.ok(!S.canTransition('novo','aceito','motoboy'));
  assert.ok(!S.canTransition('novo','aceito','cliente'));
  assert.ok(S.canTransition('saiu_para_entrega','entregue','motoboy'));
});
test('estado canônico derivado sem migração',()=>{
  assert.equal(S.canonicalState({status:'novo',pagamentoOnline:{status:'pendente'}}),'aguardando_pagamento');
  assert.equal(S.canonicalState({status:'novo',pagamentoOnline:{status:'pago'}}),'aguardando_estabelecimento');
  assert.equal(S.canonicalState({status:'preparando',pagamentoOnline:{status:'pago'}}),'em_preparacao');
  assert.equal(S.canonicalState({status:'cancelado',pagamentoOnline:{status:'pago'}}),'reembolso_solicitado');
  assert.equal(S.canonicalState({status:'entregue',pagamentoOnline:{status:'estornado'}}),'reembolsado');
});
console.log('order-state ok');
