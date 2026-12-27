const test=require('node:test'),assert=require('node:assert/strict'),B=require('./billing-domain.cjs');
test('taxa plataforma = pedido + 10% entrega',()=>{assert.equal(B.platformFeeCents(299,80),379)});
test('MP padrão desligado',()=>{assert.equal(B.defaultGateway.gateway,'mercadopago');assert.equal(B.defaultGateway.ativo,false);assert(B.gatewayValid(B.defaultGateway))});
test('gross-up Pix MP 0,99% protege líquido',()=>{const r=B.grossUp(6399,'pix_online');assert(r.totalCentavos-Math.round(r.totalCentavos*99/10000)>=6399-1);assert.equal(r.taxaGatewayCentavos,r.totalCentavos-6399)});
test('gross-up débito e crédito MP',()=>{for(const [m,bps] of [['debito_online',199],['cartao_online',398]]){const r=B.grossUp(6399,m);assert(r.totalCentavos-Math.round(r.totalCentavos*bps/10000)>=6399-1)}});
test('Asaas opção pix fixo',()=>{assert.deepEqual(B.grossUp(5000,'pix_online',{...B.defaultGateway,gateway:'asaas'}),{totalCentavos:5215,taxaGatewayCentavos:215})});
test('sem repasse não altera',()=>{assert.equal(B.grossUp(5000,'pix_online',{...B.defaultGateway,repassarTaxaGateway:false}).totalCentavos,5000)});
