import test from 'node:test';
import assert from 'node:assert/strict';
import {courierIconSvg,courierMarkerIcon} from './courierIcon.js';

test('ícone do motoboy é SVG com moto e selo, sem seta sem heading',()=>{
  const svg=courierIconSvg(null);
  assert.match(svg,/<svg /);
  assert.match(svg,/circle cx="15.5"/); // roda traseira
  assert.match(svg,/circle cx="33.5"/); // roda dianteira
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
  assert.equal(icon.anchor.x,22);
  assert.equal(icon.scaledSize.w,44);
});
