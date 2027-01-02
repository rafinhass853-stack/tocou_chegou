import test from 'node:test';
import assert from 'node:assert/strict';
import {storeIconSvg,storeMarkerIcon} from './storeIcon.js';

test('ícone da loja é fachada com toldo coral e sino, sem pino padrão',()=>{
  const svg=storeIconSvg();
  assert.match(svg,/<svg /);
  assert.match(svg,/#E4572E/); // toldo coral
  assert.match(svg,/#16305E/); // fachada/anel navy
  assert.match(svg,/#F5C400/); // sino/porta âmbar
  assert.match(svg,/M13 21\.5/); // toldo
});
test('marker da loja usa data URI SVG ancorado no centro',()=>{
  const g={Size:class{constructor(w,h){this.w=w;this.h=h}},Point:class{constructor(x,y){this.x=x;this.y=y}}};
  const icon=storeMarkerIcon(g);
  assert.match(icon.url,/^data:image\/svg\+xml/);
  assert.equal(icon.anchor.x,24);
  assert.equal(icon.scaledSize.w,48);
});
