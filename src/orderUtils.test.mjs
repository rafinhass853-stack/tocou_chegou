import test from 'node:test';
import assert from 'node:assert/strict';
import {isOrderLate,orderAgeMinutes,orderStatusClass} from './orderUtils.js';
const now=Date.parse('2026-12-27T18:00:00Z');
test('classifica atraso por status e mantém pedido sem data seguro',()=>{
  assert.equal(orderAgeMinutes({criadoEm:now-16*60000},now),16);
  assert.equal(isOrderLate({status:'novo',criadoEm:now-16*60000},now),true);
  assert.equal(isOrderLate({status:'novo',criadoEm:now-15*60000},now),false);
  assert.equal(isOrderLate({status:'entregue',criadoEm:now-999*60000},now),false);
  assert.equal(isOrderLate({status:'novo'},now),false);
});
test('mapeia classes visuais sem alterar estados legados',()=>{
  assert.equal(orderStatusClass('entregue'),'green');
  assert.equal(orderStatusClass('cancelado'),'red');
  assert.equal(orderStatusClass('novo'),'amber');
  assert.equal(orderStatusClass('aceito'),'');
});
