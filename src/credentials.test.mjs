import test from 'node:test';import assert from 'node:assert/strict';
import {maskDocument,maskDocumentPartial,validDocument,normalizePhoneBR,maskPhone,maskPlate,validPlate,courierLoginIdentifier,loginIdentifier} from './credentials.js';
test('máscaras espelhadas de documento, telefone e placa',()=>{
  assert.equal(maskDocument('52998224725'),'529.982.247-25');
  assert.equal(maskDocument('04252011000110'),'04.252.011/0001-10');
  assert.equal(maskDocumentPartial('52998224725'),'***.***.247-25');
  assert.equal(maskPhone('5516999999999'),'(16) 99999-9999');
  assert.equal(maskPhone('16999999999'),'(16) 99999-9999');
  assert.equal(maskPhone('551633334444'),'(16) 3333-4444');
  assert.equal(maskPhone('16'),'(16');
  assert.equal(maskPlate('abc1d23'),'ABC-1D23');
  assert.equal(maskPlate('ABC1234'),'ABC-1234');
});
test('validações de documento, telefone e placa iguais às do servidor',()=>{
  assert(validDocument('529.982.247-25'));assert(validDocument('04.252.011/0001-10'));
  assert(!validDocument('52998224726'));assert(!validDocument('11111111111'));
  assert.equal(normalizePhoneBR('(16) 99999-9999'),'5516999999999');
  assert.equal(normalizePhoneBR('+55 16 3333-4444'),'551633334444');
  assert.equal(normalizePhoneBR('99999-9999'),null);
  assert(validPlate('ABC1D23'));assert(validPlate('ABC1234'));assert(!validPlate('ABC12D3'));
});
test('login do motoboy é derivado do telefone, sem e-mail real',async()=>{
  const a=await courierLoginIdentifier('(16) 99999-9999');
  assert.equal(a,await courierLoginIdentifier('+5516999999999'));
  assert.match(a,/^motoboy\.[0-9a-f]{48}@telefone\.tocouchegou\.invalid$/);
  assert(!a.includes('99999'));
  await assert.rejects(courierLoginIdentifier('99999-9999'),/telefone com DDD/);
  await assert.rejects(loginIdentifier(a),/CPF\/CNPJ/);
});
test('login do cliente por celular ou CPF',async()=>{
  const {parseCustomerIdentifier,maskCustomerIdentifier,customerLoginIdentifier}=await import('./credentials.js');
  assert.deepEqual(parseCustomerIdentifier('(16) 99999-9999'),{tipo:'celular',cpf:null,celular:'5516999999999',ambiguo:false});
  assert.equal(parseCustomerIdentifier('529.982.247-25').tipo,'cpf');
  assert.equal(parseCustomerIdentifier('52998224725').ambiguo,true); // 11 dígitos: pode ser os dois
  assert.equal(parseCustomerIdentifier('123'),null);
  assert.equal(maskCustomerIdentifier('529.98224725'),'529.982.247-25');
  assert.equal(maskCustomerIdentifier('(16999999999'),'(16) 99999-9999');
  const a=await customerLoginIdentifier('(16) 99999-9999');
  assert.match(a,/^cliente\.[0-9a-f]{48}@telefone\.tocouchegou\.invalid$/);
  assert(!a.includes('99999'));
});
