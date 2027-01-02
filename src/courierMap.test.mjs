import test from 'node:test';import assert from 'node:assert/strict';
import {courierRoute,courierStageLabel,validPosition} from './courierMap.js';
test('rota coleta -> destinos só com entrega aceita e endereços',()=>{
  assert.equal(courierRoute(null),null);
  assert.equal(courierRoute({id:'e1',coleta:'Loja, Rua A',destinos:[]}),null);
  const r=courierRoute({id:'e1',coleta:'Loja, Rua A',destinos:['Cliente, Rua B','Cliente 2, Rua C']});
  assert.equal(r.origin,'Loja, Rua A');assert.equal(r.destination,'Cliente 2, Rua C');
  assert.deepEqual(r.waypoints,['Cliente, Rua B']);
});
test('chave da rota não muda com GPS nem etapa (sem recálculo)',()=>{
  const base={id:'e1',coleta:'Loja, Rua A',destinos:['Cliente, Rua B']};
  assert.equal(courierRoute({...base,status:'aceita'}).key,courierRoute({...base,status:'em_transporte'}).key);
  assert.notEqual(courierRoute(base).key,courierRoute({...base,id:'e2'}).key);
  assert.notEqual(courierRoute(base).key,courierRoute({...base,destinos:['Outro, Rua D']}).key);
});
test('etapa e posição',()=>{
  assert.match(courierStageLabel('aceita'),/coleta/);
  assert.match(courierStageLabel('em_transporte'),/destino/);
  assert(validPosition({lat:-22.01,lng:-47.89}));assert(!validPosition({lat:999,lng:0}));assert(!validPosition(null));
});
