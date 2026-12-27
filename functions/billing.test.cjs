const test=require('node:test'),assert=require('node:assert/strict'),B=require('./billing-domain.cjs');
test('taxa plataforma = pedido + 10% entrega',()=>{assert.equal(B.platformFeeCents(299,80),379)});
test('gross-up pix repassa taxa fixa',()=>{assert.deepEqual(B.grossUp(5000,'pix_online'),{totalCentavos:5215,taxaGatewayCentavos:215})});
test('gross-up cartão protege líquido',()=>{const r=B.grossUp(5000,'cartao_online');assert(r.totalCentavos-Math.round(r.totalCentavos*299/10000)-49>=5000-1);assert.equal(r.taxaGatewayCentavos,r.totalCentavos-5000)});
test('sem repasse não altera',()=>{assert.equal(B.grossUp(5000,'pix_online',{...B.defaultGateway,repassarTaxaGateway:false}).totalCentavos,5000)});
test('config desligada por padrão',()=>{assert.equal(B.defaultGateway.ativo,false);assert(B.gatewayValid(B.defaultGateway))});
