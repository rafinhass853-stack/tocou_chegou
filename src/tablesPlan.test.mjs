import {test} from 'node:test';import assert from 'node:assert/strict';
import {tablesPlanState,TABLES_PLAN_PRICE_CENTS} from './tablesPlan.js';
test('plano mesas R$ 99,90: sem plano, trial e vencido',()=>{
  const now=Date.UTC(2027,0,2,15);
  assert.equal(TABLES_PLAN_PRICE_CENTS,9990);
  assert.equal(tablesPlanState({},now).ativo,false);
  assert.equal(tablesPlanState({status:'trial',vencimentoEm:now+86400000},now).ativo,true);
  assert.equal(tablesPlanState({status:'ativo',vencimentoEm:{toMillis:()=>now-1}},now).status,'vencido');
});
