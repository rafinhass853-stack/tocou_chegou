import test from 'node:test';
import assert from 'node:assert/strict';
import {sortStores,sharePayload,sanitizeCart} from './discovery.js';

test('ordenação da vitrine: avaliação real primeiro, sem inventar nota',()=>{
  const lojas=[{nome:'Sem nota',total:50},{nome:'Boa',total:5,avaliacaoMedia:4.8,avaliacaoTotal:10},{nome:'Ótima',total:3,avaliacaoMedia:5,avaliacaoTotal:2}];
  assert.deepEqual(sortStores(lojas,'avaliacao').map(x=>x.nome),['Ótima','Boa','Sem nota']);
  assert.deepEqual(sortStores(lojas,'nome').map(x=>x.nome),['Boa','Ótima','Sem nota']);
  assert.deepEqual(sortStores(lojas,'itens').map(x=>x.nome),['Sem nota','Boa','Ótima']);
});
test('compartilhar cardápio monta texto com nome e link',()=>{
  const p=sharePayload({nome:'Confeitaria da Bi'},'https://tocouchegou.web.app/cardapio/confeitaria-da-bi');
  assert.match(p.title,/Confeitaria da Bi/);assert.match(p.text,/Confeitaria da Bi/);assert.match(p.url,/confeitaria-da-bi$/);
});
test('carrinho restaurado descarta item sumido/esgotado e limita quantidade',()=>{
  const menu={produtos:[{id:'a',nome:'Bolo',adicionais:[{id:'x'}]},{id:'b',nome:'Fim',esgotado:true}],combos:[]};
  const {cart,removidos}=sanitizeCart({'produto:a':{tipo:'produto',id:'a',quantidade:99,adicionais:['x','z']},'produto:b':{tipo:'produto',id:'b',quantidade:1},'produto:c':{tipo:'produto',id:'c',quantidade:1}},menu);
  assert.equal(cart['produto:a'].quantidade,50);
  assert.deepEqual(cart['produto:a'].adicionais,['x']);
  assert.equal(Object.keys(cart).length,1);
  assert.equal(removidos,2);
});
