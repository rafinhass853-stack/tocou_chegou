import assert from 'node:assert/strict';
import {summarizeStorePayments,storePaymentsCsv} from './storeFinance.js';
const rows=[
 {status:'pago',totalCentavos:10000,parteLojaCentavos:9401,taxaPlataformaCentavos:399,taxaGatewayCentavos:200,pedidoId:'abc12345678',metodo:'pix_online',webhookStatus:'confirmado'},
 {status:'pendente',totalCentavos:5000,parteLojaCentavos:4701,taxaPlataformaCentavos:299,taxaGatewayCentavos:0,pedidoId:'def87654321',metodo:'cartao_online'},
 {status:'erro',totalCentavos:9999,parteLojaCentavos:1,taxaPlataformaCentavos:1,taxaGatewayCentavos:1},
];
const s=summarizeStorePayments(rows);
assert.equal(s.recebidoClienteCentavos,10000);
assert.equal(s.aReceberLojaCentavos,9401);
assert.equal(s.taxaPlataformaCentavos,399);
assert.equal(s.pendenteCentavos,5000);
const csv=storePaymentsCsv(rows,()=>'02/01/2027');
assert.match(csv,/Parte loja/);assert.match(csv,/9401/);assert.match(csv,/confirmado/);
console.log('storeFinance ok');
