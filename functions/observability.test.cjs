'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {HttpsError}=require('firebase-functions/v2/https');
const {guard}=require('./observability.cjs');

test('guard preserva retorno e HttpsError conhecido',async()=>{
  assert.equal(await guard(async()=>42)({}),42);
  await assert.rejects(guard(async()=>{throw new HttpsError('not-found','Não encontrado.')})({}),
    ex=>ex.code==='not-found'&&ex.message==='Não encontrado.');
});

test('guard sanitiza erro inesperado sem vazar detalhe',async()=>{
  await assert.rejects(guard(async()=>{throw new Error('segredo interno do banco')})({}),
    ex=>ex.code==='internal'&&!ex.message.includes('segredo'));
});
