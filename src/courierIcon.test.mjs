import test from 'node:test';
import assert from 'node:assert/strict';
import {courierIconSvg,courierMarkerIcon} from './courierIcon.js';

test('ícone do motoboy é silhueta navy com baú e linhas de velocidade, sem seta sem heading',()=>{
  const svg=courierIconSvg(null);
  assert.match(svg,/<svg /);
  assert.match(svg,/circle cx="17" cy="34.6"/); // roda traseira
  assert.match(svg,/circle cx="36.4" cy="34.6"/); // roda dianteira
  assert.match(svg,/M14.6 15.2/); // baú de entrega
  assert.equal((svg.match(/<rect /g)||[]).length,3); // linhas de velocidade
  assert.match(svg,/#16305E/); // silhueta azul-marinho
  assert.match(svg,/#0FA8E0/); // linhas ciano
  assert.doesNotMatch(svg,/rotate\(/);
});

test('heading gira só a seta de direção, normalizado',()=>{
  assert.match(courierIconSvg(90),/rotate\(90 24 24\)/);
  assert.match(courierIconSvg(450),/rotate\(90 24 24\)/);
  assert.match(courierIconSvg(-90),/rotate\(270 24 24\)/);
  assert.doesNotMatch(courierIconSvg(undefined),/rotate\(/);
});

test('marker icon usa data URI SVG ancorado no centro',()=>{
  const g={Size:class{constructor(w,h){this.w=w;this.h=h}},Point:class{constructor(x,y){this.x=x;this.y=y}}};
  const icon=courierMarkerIcon(g,0);
  assert.match(icon.url,/^data:image\/svg\+xml/);
  assert.equal(icon.anchor.x,24);
  assert.equal(icon.scaledSize.w,48);
});
