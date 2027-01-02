import test from 'node:test';import assert from 'node:assert/strict';
import {summarizeOrders,summarizeCourier,menuQuality,ordersCsv,courierCsv} from './panelInsights.js';
const ts=ms=>({toMillis:()=>ms});
const now=Date.parse('2027-01-02T15:00:00-03:00');
test('pedidos: hoje/7d em SP, cancelado fora de ticket/top, taxa rotulável',()=>{
  const s=summarizeOrders([
    {id:'a',status:'entregue',criadoEm:ts(now-3600000),totalCentavos:5000,estabelecimentoNome:'Loja A',itens:[{nome:'Pizza',quantidade:2,subtotalCentavos:4000}]},
    {id:'b',status:'cancelado',criadoEm:ts(now-3600000),totalCentavos:9999,estabelecimentoNome:'Loja A',itens:[{nome:'Pizza',quantidade:9,subtotalCentavos:9000}]},
    {id:'c',status:'novo',criadoEm:ts(now-3*86400000),totalCentavos:3000,estabelecimentoNome:'Loja B',itens:[{nome:'Suco',quantidade:1,subtotalCentavos:1000}]},
    {id:'d',status:'entregue',criadoEm:ts(now-30*86400000),totalCentavos:1000,estabelecimentoNome:'Loja B',itens:[]},
  ],now);
  assert.equal(s.hoje,2);assert.equal(s.ultimos7,3);assert.equal(s.taxaCancelamentoPct,25);
  assert.equal(s.ticketMedioCentavos,3000);assert.equal(s.topItens[0].quantidade,2);
  assert.equal(s.topLojas[0].nome,'Loja B');assert.equal(s.receitaEntreguesCentavos,6000);
});
test('vazio não inventa número',()=>{const s=summarizeOrders([],now);assert.equal(s.ticketMedioCentavos,null);assert.equal(s.taxaCancelamentoPct,null);assert.deepEqual(s.topItens,[])});
test('motoboy: só líquido, pendente/enviado/pago separados',()=>{
  const s=summarizeCourier(
    [{status:'entregue',criadoEm:ts(now-1000),repasseCentavos:1200},{status:'entregue',criadoEm:ts(now-2*86400000),repasseCentavos:800},{status:'cancelada',criadoEm:ts(now),repasseCentavos:5000}],
    [{status:'pendente',valorCentavos:1200},{status:'enviado',valorCentavos:800},{status:'pago',valorCentavos:300}],now);
  assert.equal(s.entreguesHoje,1);assert.equal(s.liquidoHojeCentavos,1200);assert.equal(s.liquido7Centavos,2000);
  assert.equal(s.repassePendenteCentavos,1200);assert.equal(s.repassePagoCentavos,300);
});
test('qualidade do cardápio conta só ativos p/ foto/preço',()=>{
  const q=menuQuality([{ativo:true,imagem:'x',precoCentavos:100,categoria:'Pizza'},{ativo:true,imagem:'',precoCentavos:0,categoria:'Pizza',esgotado:true},{ativo:false,imagem:'',precoCentavos:0,categoria:'Bebida'}]);
  assert.deepEqual(q,{total:3,ativos:2,semFoto:1,semPreco:1,esgotados:1,categorias:2});
});
test('CSV escapa e não leva dado pessoal / total da loja',()=>{
  const csv=ordersCsv([{id:'12345678',criadoEm:ts(now),estabelecimentoNome:'Loja "A";x',status:'entregue',totalCentavos:5000,cliente:{nome:'Segredo',celular:'999'},endereco:{completo:'Rua X'}}],()=>'02/01/2027');
  assert.ok(csv.includes('"Loja ""A"";x"'));assert.ok(!csv.includes('Segredo'));assert.ok(!csv.includes('Rua X'));
  const moto=courierCsv([{status:'entregue',criadoEm:ts(now),estabelecimentoNome:'Loja A',repasseCentavos:1200,totalCentavos:9999}],()=>'02/01/2027');
  assert.ok(moto.includes('1200'));assert.ok(!moto.includes('9999'));
});
