const test=require('node:test'),assert=require('node:assert');
const {paymentRow,summarize,balanceView,onlyPlatformRows}=require('./mp-panel-domain.cjs');
test('painel MP normaliza pagamento, liberação e estorno sem inventar',()=>{
  const rows=[paymentRow({id:1,status:'approved',payment_method_id:'pix',date_approved:'2027-01-01T10:00:00.000-03:00',money_release_date:'2027-01-01T11:00:00.000-03:00',transaction_details:{total_paid_amount:63.99,net_received_amount:60},fee_details:[{amount:3.99}]}),
    paymentRow({id:2,status:'approved',payment_method_id:'visa',date_approved:'2027-01-02T10:00:00.000-03:00',money_release_date:'2027-01-20T10:00:00.000-03:00',transaction_details:{total_paid_amount:100,net_received_amount:92},fee_details:[{amount:8}]}),
    paymentRow({id:3,status:'charged_back',transaction_details:{total_paid_amount:50,net_received_amount:46}})];
  const s=summarize(rows,Date.parse('2027-01-02T12:00:00-03:00'));
  assert.equal(s.liquidoCentavos,15200);assert.equal(s.liberadoCentavos,6000);assert.equal(s.aLiberarCentavos,9200);
  assert.equal(s.estornadosQtd,1);assert.equal(s.porDia.length,2);
  assert.equal(balanceView({}),null);assert.equal(balanceView({available_balance:10.5}).disponivelCentavos,1050);
});
test('painel MP só mostra pedido real da plataforma, não movimentação pessoal',()=>{
  const rows=[paymentRow({id:10,status:'approved',external_reference:'pedido-1',transaction_details:{total_paid_amount:13.99,net_received_amount:10}}),
    paymentRow({id:11,status:'approved',external_reference:'',transaction_details:{total_paid_amount:500,net_received_amount:500}}),
    paymentRow({id:12,status:'approved',external_reference:'outra-coisa',transaction_details:{total_paid_amount:80,net_received_amount:80}})];
  const out=onlyPlatformRows(rows,new Set(['pedido-1']));
  assert.equal(out.length,1);assert.equal(out[0].id,'10');
  assert.equal(summarize(onlyPlatformRows(rows,new Set())).liquidoCentavos,0);
});
