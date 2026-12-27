import test from 'node:test';import assert from 'node:assert/strict';
import {loginContextForPath,canUseLoginContext} from './accessRoutes.js';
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
