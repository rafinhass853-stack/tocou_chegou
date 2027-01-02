const {test}=require('node:test');const assert=require('node:assert/strict');
const T=require('./tables-domain.cjs');
test('mesas: config, mesa, conta com taxa opcional e pagamento presencial',()=>{
  assert.deepEqual(T.tableConfig({}),{ativa:true,taxaServicoPercentual:10,taxaServicoPadrao:true});
  assert.throws(()=>T.tableConfig({taxaServicoPercentual:31}),/0% e 30%/);
  assert.deepEqual(T.tableData({numero:'7',capacidade:6}),{numero:7,nome:'',capacidade:6,ativa:true});
  assert.throws(()=>T.tableData({numero:0}),/número da mesa/);
  const itens=[{subtotalCentavos:5000},{subtotalCentavos:1000,status:'cancelado'}];
  assert.deepEqual(T.billTotals(itens,10,true),{subtotalCentavos:5000,taxaServicoPercentual:10,taxaServicoCentavos:500,totalCentavos:5500});
  assert.equal(T.billTotals(itens,10,false).totalCentavos,5000);
  assert.equal(T.closeData({formaPagamentoPresencial:'pix_presencial',pessoas:2},T.tableConfig({})).aplicarTaxaServico,true);
  assert.throws(()=>T.closeData({formaPagamentoPresencial:'pix_online'},{}),/paga no salão/);
  assert.equal(T.canKitchenTransition('novo','preparando'),true);
  assert.equal(T.canKitchenTransition('entregue','novo'),false);
});
test('mesas: painel gerencial resume ocupação, vendas do dia e garçons',()=>{
  const now=Date.now(),ts={toDate:()=>new Date(now)};
  const ins=T.tableInsights([
    {status:'fechada',totalCentavos:11000,garcomNome:'Ana',fechadoEm:ts},
    {status:'fechada',totalCentavos:5500,garcomNome:'Ana',fechadoEm:ts},
    {status:'aberta',totalCentavos:3000,garcomNome:'Beto'},
  ],[{ativa:true,status:'ocupada'},{ativa:true,status:'livre'},{ativa:false,status:'livre'}],now);
  assert.equal(ins.mesasAtivas,2);assert.equal(ins.ocupacaoPercentual,50);
  assert.equal(ins.vendasHojeCentavos,16500);assert.equal(ins.ticketMedioHojeCentavos,8250);
  assert.equal(ins.valorAbertoCentavos,3000);
  assert.deepEqual(ins.rankingGarcons,[{nome:'Ana',comandas:2,totalCentavos:16500}]);
});

test('mesas: plano fixo R$ 99,90, trial, vencimento e renovação',()=>{
  const now=Date.UTC(2027,0,2,15);
  assert.equal(T.TABLES_PLAN_PRICE_CENTS,9990);
  assert.deepEqual(T.tablesPlanState({},now),{status:'inativo',ativo:false,valorCentavos:9990,vencimentoMs:null});
  const trial=T.tablesPlanInput({acao:'trial'},now,{});
  assert.equal(trial.status,'trial');assert.equal(trial.cobrar,false);assert.equal(trial.vencimentoMs,now+30*86400000);
  assert.equal(T.tablesPlanState({status:'trial',vencimentoEm:trial.vencimentoMs},now).ativo,true);
  assert.equal(T.tablesPlanState({status:'ativo',vencimentoEm:now-1},now).status,'vencido');
  const renovacao=T.tablesPlanInput({acao:'ativar',dias:30},now,{status:'ativo',vencimentoEm:now+10*86400000});
  assert.equal(renovacao.cobrar,true);assert.equal(renovacao.vencimentoMs,now+40*86400000);
  assert.equal(T.tablesPlanInput({acao:'desativar'},now,{status:'ativo',vencimentoEm:now+86400000}).status,'inativo');
  assert.throws(()=>T.tablesPlanInput({acao:'ativar',dias:0},now,{}),/1 e 31/);
  assert.throws(()=>T.tablesPlanInput({acao:'ativar',dias:366},now,{}),/1 e 31/);
});
