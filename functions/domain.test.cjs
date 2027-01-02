const {test}=require('node:test');const assert=require('node:assert/strict');const d=require('./domain.cjs');
test('documentos e duplicação de formato',()=>{assert(d.validDocument('529.982.247-25','motoboy'));assert(d.validDocument('04.252.011/0001-10','estabelecimento'));assert(!d.validDocument('11111111111','motoboy'));assert(!d.validDocument('52998224726','motoboy'));assert(!d.validDocument('04.252.011/0001-10','motoboy'))});
test('tarifa inteira e rateio exato',()=>{assert.deepEqual(d.quote(3000,2,d.defaultRates),{distanciaMetros:3000,totalCentavos:1400,taxaCentavos:100,repasseCentavos:1300});assert.equal(d.quote(10,1,d.defaultRates).totalCentavos,800);assert.throws(()=>d.quote(-1,1,d.defaultRates));assert.throws(()=>d.quote(1000,0,d.defaultRates));assert(!d.ratesValid({...d.defaultRates,taxaEntregaPlataformaCentavos:-1}));assert.equal(d.quote(3000,1,{...d.defaultRates,taxaEntregaPlataformaCentavos:150}).taxaCentavos,150)});
test('transições, saldo e validade de presença',()=>{assert(d.canTransition('aceita','coletada'));assert(!d.canTransition('aceita','entregue'));assert(d.available(1000,1000));assert(!d.available(999,1000));assert(!d.available(1000,-1));assert(d.presenceFresh({online:true,atualizadoEm:{toMillis:()=>999}},1000));assert(!d.presenceFresh({online:true,atualizadoEm:{toMillis:()=>0}},121000))});
test('e-mail real e documentos id',()=>{assert(d.emailValid('loja@example.com'));assert(!d.emailValid('123@tocouchegou.app'));assert(!d.validId('../teste'));assert(d.validId('abc12345'))});

test('credenciais de estabelecimento e política de senha',()=>{assert.equal(d.loginEmail('04.252.011/0001-10'),d.loginEmail('04252011000110'));assert(!d.emailValid(d.loginEmail('04252011000110')));assert(!d.validPassword('12345'));assert(d.validPassword('Exemplo-1234'));assert(!d.validPassword('          '));});

test('telefone BR canônico, variantes legadas e login do motoboy',()=>{
  for(const v of ['16999999999','(16) 99999-9999','+55 16 99999-9999','0055 16 99999-9999','016999999999','5516999999999'])
    assert.equal(d.normalizePhone(v),'5516999999999',v);
  assert.equal(d.normalizePhone('1633334444'),'551633334444');
  for(const v of ['999999999','0169999999','123','telefone','55169999999999','',null,undefined])
    assert.equal(d.normalizePhone(v),null,String(v));
  assert.deepEqual(d.phoneVariants('(16) 99999-9999'),['5516999999999','16999999999','016999999999']);
  assert.equal(d.courierLoginEmail('(16) 99999-9999'),d.courierLoginEmail('+5516999999999'));
  assert.match(d.courierLoginEmail('16999999999'),/^motoboy\.[0-9a-f]{48}@telefone\.tocouchegou\.invalid$/);
  assert(!d.courierLoginEmail('16999999999').includes('99999'));
  assert.equal(d.courierLoginEmail('123'),null);
  assert(!d.emailValid(d.courierLoginEmail('16999999999')));
});
test('placa Mercosul e antiga normalizadas',()=>{
  assert.equal(d.normalizePlate('abc-1d23'),'ABC1D23');assert(d.validPlate('ABC1D23'));
  assert(d.validPlate('abc1234'));assert(!d.validPlate('AB12345'));assert(!d.validPlate('ABC12D3'));assert(!d.validPlate(''));
});
test('identificador do cliente: celular, CPF e ambíguo',()=>{
  assert.equal(d.parseCustomerIdentifier('(16) 99999-9999').tipo,'celular');
  assert.equal(d.parseCustomerIdentifier('529.982.247-25').tipo,'cpf');
  assert.equal(d.parseCustomerIdentifier('52998224725').ambiguo,true);
  assert.equal(d.parseCustomerIdentifier('529.982.247-26'),null);
  assert.match(d.customerLoginEmail('16999999999'),/^cliente\.[0-9a-f]{48}@telefone\.tocouchegou\.invalid$/);
});
test('entrega própria: taxa mínima ou km, legado fixo',()=>{
  const cfg={ativa:true,taxaMinimaCentavos:500,porKmCentavos:200};
  assert.equal(d.ownDeliveryFee(cfg,1000),500);
  assert.equal(d.ownDeliveryFee(cfg,4000),800);
  assert.equal(d.ownDeliveryFee({ativa:true,taxaCentavos:600},9000),600);
  assert.equal(d.ownDeliveryFee({ativa:true,taxaMinimaCentavos:500,porKmCentavos:0},null),500);
  assert.throws(()=>d.ownDeliveryFee(cfg,null),/distância/);
  assert.equal(d.ownDeliveryConfig({ativa:false,taxaCentavos:500}),null);
});

test('PIN entrega criptográfico, hash e trava de tentativas',()=>{
  const {deliveryPin,deliveryPinHash,deliveryPinMatches,pinAttemptState,courierEligible,testBypassAllowed}=require('./domain.cjs');
  const pin=deliveryPin();assert.match(pin,/^\d{6}$/);
  const hash=deliveryPinHash('pedido123',pin);
  assert.equal(deliveryPinMatches('pedido123',pin,hash),true);
  assert.equal(deliveryPinMatches('pedido123','000000',hash),false);
  assert.equal(deliveryPinMatches('pedido123','4321',null,'4321'),true);
  assert.equal(pinAttemptState({pinTentativas:5,pinBloqueadoAteMs:2000},1000).bloqueado,true);
  assert.equal(courierEligible({ativo:true,elegibilidadeVerificada:true,cpf:'39053344705',cnhCategoria:'A',cnhValidade:'2099-01-01',placa:'ABC1D23'}),true);
  assert.equal(courierEligible({ativo:true,elegibilidadeVerificada:false,cpf:'39053344705',cnhCategoria:'A',cnhValidade:'2099-01-01',placa:'ABC1D23'}),false);
  assert.equal(testBypassAllowed({GCLOUD_PROJECT:'tocouchegou'}),false);
  assert.equal(testBypassAllowed({FUNCTIONS_EMULATOR:'true'}),true);
});
