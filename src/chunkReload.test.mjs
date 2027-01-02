import test from 'node:test';
import assert from 'node:assert/strict';
import {shouldReloadForChunkError,clearChunkReloadFlag,CHUNK_RELOAD_KEY} from './chunkReload.js';

const fakeStorage=()=>{const m=new Map();return{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};

test('chunk antigo após deploy recarrega uma única vez, sem loop',()=>{
  const s=fakeStorage();
  assert.equal(shouldReloadForChunkError(s),true);
  assert.equal(s.getItem(CHUNK_RELOAD_KEY),'1');
  assert.equal(shouldReloadForChunkError(s),false);
  clearChunkReloadFlag(s);
  assert.equal(shouldReloadForChunkError(s),true);
});
test('storage indisponível não recarrega nem quebra',()=>{
  const broken={getItem(){throw Error('x')},setItem(){throw Error('x')},removeItem(){throw Error('x')}};
  assert.equal(shouldReloadForChunkError(broken),false);
  clearChunkReloadFlag(broken);
});
