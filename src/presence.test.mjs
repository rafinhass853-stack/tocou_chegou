import test from 'node:test';import assert from 'node:assert/strict';
import {saveOnlineIntent,clearOnlineIntent,readOnlineIntent,ONLINE_MAX_AGE_MS} from './presence.js';
import {mergeSavedAddress,addressFromPlace,hasCoords} from './customerAddress.js';
import {courierRoute} from './courierMap.js';
const mem=()=>{const m=new Map();return{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
test('online do motoboy sobrevive a refresh e expira na janela',()=>{
  const s=mem();saveOnlineIntent(s,'u1',true,1000);
  assert.deepEqual(readOnlineIntent(s,'u1',2000),{online:true,sharing:true,em:1000});
  assert.equal(readOnlineIntent(s,'u1',1000+ONLINE_MAX_AGE_MS+1),null);
  assert.equal(readOnlineIntent(s,'outro',2000),null);
  clearOnlineIntent(s,'u1');assert.equal(readOnlineIntent(s,'u1',2000),null);
});
test('endereço salvo preenche sem apagar digitado e traz coordenadas',()=>{
  const saved={texto:'Rua A, Centro, São Carlos - SP',numero:'100',bairro:'Centro',cidade:'São Carlos',uf:'SP',cep:'13560-000',lat:-22.01,lng:-47.89};
  const merged=mergeSavedAddress({texto:'',numero:'',complemento:'apto 2'},saved);
  assert.equal(merged.texto,saved.texto);assert.equal(merged.numero,'100');assert.equal(merged.complemento,'apto 2');assert(hasCoords(merged));
  const typed=mergeSavedAddress({texto:'Rua B digitada',numero:'55'},saved);
  assert.equal(typed.texto,'Rua B digitada');assert.equal(typed.numero,'55');assert(!hasCoords(typed));
});
test('seleção do Places estrutura bairro/cidade/UF/CEP e coordenadas',()=>{
  const a=addressFromPlace({endereco:'Rua A, Centro',bairro:'Centro',cidade:'São Carlos',uf:'SP',cep:'13560-000',lat:-22.01,lng:-47.89},{texto:'Rua A',numero:'100',complemento:''});
  assert.equal(a.bairro,'Centro');assert.equal(a.cep,'13560-000');assert.equal(a.numero,'100');assert(hasCoords(a));
});
test('rota do motoboy usa coordenadas do destino quando existem',()=>{
  const r=courierRoute({id:'e1',coleta:'Loja, Rua X',destinos:['Rua A, nº 100'],detalhesDestinos:[{numero:'100',lat:-22.01,lng:-47.89}]});
  assert.deepEqual(r.destination,{lat:-22.01,lng:-47.89});
  const sem=courierRoute({id:'e1',coleta:'Loja',destinos:['Rua A, nº 100']});
  assert.equal(sem.destination,'Rua A, nº 100');
});
