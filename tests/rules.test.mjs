import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,updateDoc,getDocs,collection,query,where} from 'firebase/firestore';
let env;
const projectId='demo-tocou-chegou';
before(async()=>{
  env=await initializeTestEnvironment({projectId,firestore:{rules:readFileSync('firestore.rules','utf8')}});
  await env.withSecurityRulesDisabled(async c=>{
    const db=c.firestore();
    for(const [p,d] of Object.entries({
      'acessos/admin-test':{papel:'adm',ativo:true},'acessos/loja-1':{papel:'estabelecimento',ativo:true,entidadeId:'store-0001'},
      'acessos/loja-2':{papel:'estabelecimento',ativo:true,entidadeId:'store-0002'},'acessos/courier':{papel:'motoboy',ativo:true,entidadeId:'courier-01'},
      'acessos/disabled':{papel:'motoboy',ativo:false,entidadeId:'courier-02'},'acessos/fake-admin':{papel:'adm',ativo:true},
      'estabelecimentos/store-0001':{nome:'Loja A'},'estabelecimentos/store-0002':{nome:'Loja B'},
      'motoboys/courier-01':{nome:'Entregador'},'entregas/order-0001':{estabelecimentoId:'store-0001',motoboyUid:'courier'},
      'entregas/order-0002':{estabelecimentoId:'store-0002'},'entregasMotoboy/order-0001':{motoboyUid:'courier',repasseCentavos:900},'entregasFinanceiro/order-0001':{totalCentavos:1000,taxaCentavos:100,repasseCentavos:900},'ofertas/offer-0001':{repasseCentavos:1000},
      'lancamentos/entry-0001':{estabelecimentoId:'store-0001',valorCentavos:100},'corridas/legacy-001':{valor:100}
    }))await setDoc(doc(db,p),d);
  });
});
after(async()=>{await env?.cleanup()});
const db=(uid,claims={})=>env.authenticatedContext(uid,claims).firestore();
test('isolamento de estabelecimentos, inclusive consultas',async()=>{
  const d=db('loja-1');
  await assertSucceeds(getDoc(doc(d,'estabelecimentos/store-0001')));
  await assertFails(getDoc(doc(d,'estabelecimentos/store-0002')));
  await assertFails(getDocs(collection(d,'estabelecimentos')));
  await assertSucceeds(getDocs(query(collection(d,'entregas'),where('estabelecimentoId','==','store-0001'))));
  await assertFails(getDoc(doc(d,'entregas/order-0002')));
  await assertFails(getDocs(collection(d,'entregas')));
  await assertFails(getDoc(doc(d,'motoboys/courier-01')));
  await assertFails(getDoc(doc(d,'ofertas/offer-0001')));
});
test('roles require trusted provision, claim and active account',async()=>{
  const unauth=env.unauthenticatedContext().firestore(),stranger=db('unprovisioned'),fake=db('fake-admin'),admin=db('admin-test',{admin:true});
  await assertFails(getDoc(doc(unauth,'estabelecimentos/store-0001')));
  await assertFails(setDoc(doc(stranger,'acessos/unprovisioned'),{papel:'adm',ativo:true}));
  await assertFails(getDoc(doc(fake,'estabelecimentos/store-0001')));
  await assertSucceeds(getDoc(doc(admin,'estabelecimentos/store-0001')));
  await assertFails(getDoc(doc(db('disabled'),'ofertas/offer-0001')));
  await assertFails(getDoc(doc(stranger,'ofertas/offer-0001')));
});
test('courier reads own assignment and sanitized offers, cannot mutate',async()=>{
  const d=db('courier');
  await assertSucceeds(getDoc(doc(d,'ofertas/offer-0001')));
  await assertSucceeds(getDoc(doc(d,'entregasMotoboy/order-0001')));
  await assertFails(getDoc(doc(d,'entregas/order-0001')));
  await assertFails(getDoc(doc(d,'entregasFinanceiro/order-0001')));
  await assertFails(getDoc(doc(d,'entregas/order-0002')));
  await assertFails(updateDoc(doc(d,'entregas/order-0001'),{status:'entregue'}));
  await assertFails(setDoc(doc(d,'presencas/courier'),{online:true}));
  await assertFails(getDoc(doc(d,'corridas/legacy-001')));
});
test('clients including admins cannot write financial records or privileged data',async()=>{
  const admin=db('admin-test',{admin:true}),store=db('loja-1');
  await assertSucceeds(getDoc(doc(store,'lancamentos/entry-0001')));
  await assertFails(setDoc(doc(admin,'lancamentos/extra-001'),{valorCentavos:100}));
  await assertFails(updateDoc(doc(admin,'estabelecimentos/store-0001'),{saldoCentavos:100}));
  await assertFails(setDoc(doc(store,'entregas/order-0003'),{estabelecimentoId:'store-0001'}));
  await assertSucceeds(getDoc(doc(admin,'corridas/legacy-001')));
});

test('a redefinição de senha bloqueia sessões antigas, inclusive leituras diretas',async()=>{
  await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'acessos/rotated-store'),{papel:'estabelecimento',ativo:true,entidadeId:'store-0001',senhaRedefinidaEmSeg:100})});
  await assertFails(getDoc(doc(db('rotated-store',{auth_time:99}),'estabelecimentos/store-0001')));
  await assertSucceeds(getDoc(doc(db('rotated-store',{auth_time:100}),'estabelecimentos/store-0001')));
  await assertFails(getDoc(doc(db('rotated-store'),'estabelecimentos/store-0001')));
});

test('cardápio público grátis exige só publicação e loja ativa; clientes e endereços nunca públicos',async()=>{
  const {Timestamp}=await import('firebase/firestore');
  await env.withSecurityRulesDisabled(async c=>{
    const d=c.firestore(),future=Timestamp.fromMillis(Date.now()+3600000),past=Timestamp.fromMillis(Date.now()-1000);
    await setDoc(doc(d,'estabelecimentos/store-0001'),{nome:'Loja A',ativo:true},{merge:true});
    await setDoc(doc(d,'planosCardapio/store-0001'),{ativo:true,venceEm:future});
    await setDoc(doc(d,'cardapiosPublicos/loja-a'),{publicado:true,vitrine:true,producaoAtiva:true,estabelecimentoId:'store-0001',planoAtivo:true,planoVenceEm:future,nome:'Loja A',produtos:[]});
    await setDoc(doc(d,'cardapiosPublicos/loja-expirada'),{publicado:true,vitrine:true,producaoAtiva:true,estabelecimentoId:'store-0001',planoAtivo:true,planoVenceEm:past,nome:'Loja A'});
    await setDoc(doc(d,'cardapiosPublicos/loja-oculta'),{publicado:false,estabelecimentoId:'store-0001',nome:'Oculta'});
    await setDoc(doc(d,'cardapios/store-0001'),{dados:{nome:'Rascunho privado'}});
    await setDoc(doc(d,'clientesCardapio/cliente-teste'),{estabelecimentoId:'store-0001',nome:'Fictício',contato:'teste@example.com',enderecos:[],criadoEm:future});
  });
  const anon=env.unauthenticatedContext().firestore(),own=db('loja-1'),other=db('loja-2'),admin=db('admin-test',{admin:true});
  await assertSucceeds(getDoc(doc(anon,'cardapiosPublicos/loja-a')));
  await assertSucceeds(getDoc(doc(anon,'cardapiosPublicos/loja-expirada'))); // sem trava de plano/vencimento
  await assertSucceeds(getDocs(query(collection(anon,'cardapiosPublicos'),where('publicado','==',true),where('vitrine','==',true),where('producaoAtiva','==',true)))); // vitrine da página inicial
  await assertFails(getDocs(collection(anon,'cardapiosPublicos'))); // sem filtro alcançaria não publicados
  await assertFails(getDoc(doc(anon,'cardapiosPublicos/loja-oculta')));
  await assertFails(getDoc(doc(anon,'cardapios/store-0001')));
  await assertFails(getDoc(doc(anon,'clientesCardapio/cliente-teste')));
  await assertFails(getDoc(doc(other,'clientesCardapio/cliente-teste')));
  await assertSucceeds(getDoc(doc(own,'clientesCardapio/cliente-teste')));
  await assertSucceeds(getDocs(query(collection(own,'clientesCardapio'),where('estabelecimentoId','==','store-0001'))));
  await assertFails(getDocs(collection(own,'clientesCardapio')));
  await assertSucceeds(getDoc(doc(admin,'clientesCardapio/cliente-teste')));
  await assertFails(setDoc(doc(own,'planosCardapio/store-0001'),{ativo:true}));
  await assertFails(setDoc(doc(anon,'clientesCardapio/teste'),{nome:'Fake'}));
  await env.withSecurityRulesDisabled(async c=>updateDoc(doc(c.firestore(),'planosCardapio/store-0001'),{ativo:false}));
  await assertSucceeds(getDoc(doc(anon,'cardapiosPublicos/loja-a'))); // plano não bloqueia mais
});

test('adversário: vitrine não vaza loja inativa/pausada e dados alheios ficam fechados',async()=>{
  await env.withSecurityRulesDisabled(async c=>{
    const d=c.firestore();
    await setDoc(doc(d,'estabelecimentos/store-inativa'),{nome:'Inativa',ativo:false});
    await setDoc(doc(d,'estabelecimentos/store-pausada'),{nome:'Pausada',ativo:true,pausadaCobranca:true});
    await setDoc(doc(d,'cardapiosPublicos/loja-inativa'),{publicado:true,estabelecimentoId:'store-inativa',nome:'Inativa'});
    await setDoc(doc(d,'cardapiosPublicos/loja-pausada'),{publicado:true,estabelecimentoId:'store-pausada',nome:'Pausada'});
    await setDoc(doc(d,'cardapiosPublicos/loja-sem-producao'),{publicado:true,vitrine:true,estabelecimentoId:'store-pausada',nome:'Sem produção'});
    await setDoc(doc(d,'pedidos/pedido-0001'),{estabelecimentoId:'store-0001',cliente:{celular:'5516999999999'}});
    await setDoc(doc(d,'cobrancasPlataforma/cob-0001'),{estabelecimentoId:'store-0001',totalCentavos:299});
    await setDoc(doc(d,'pushTokens/courier'),{token:'segredo'});
    await setDoc(doc(d,'pagamentosOnline/pag-0001'),{estabelecimentoId:'store-0001',totalCentavos:100});
    await setDoc(doc(d,'webhookEventos/wh-0001'),{gateway:'mercadopago',resultado:'confirmado'});
  });
  const anon=env.unauthenticatedContext().firestore(),other=db('loja-2'),courier=db('courier');
  await assertFails(getDoc(doc(anon,'cardapiosPublicos/loja-inativa')));
  const listed=await getDocs(query(collection(anon,'cardapiosPublicos'),where('publicado','==',true),where('vitrine','==',true),where('producaoAtiva','==',true)));
  assert.ok(!listed.docs.some(x=>['loja-inativa','loja-pausada','loja-sem-producao'].includes(x.id)));
  await assertFails(getDoc(doc(other,'pedidos/pedido-0001')));
  await assertFails(getDoc(doc(other,'cobrancasPlataforma/cob-0001')));
  await assertFails(getDoc(doc(anon,'pedidos/pedido-0001')));
  await assertFails(getDoc(doc(other,'pushTokens/courier')));
  await assertFails(getDoc(doc(courier,'pagamentosOnline/pag-0001')));
  await assertFails(getDoc(doc(other,'pagamentosOnline/pag-0001')));
  await assertSucceeds(getDoc(doc(db('loja-1'),'pagamentosOnline/pag-0001'))); // loja monitora só as transações dela
  await assertFails(getDoc(doc(other,'webhookEventos/wh-0001')));
  await assertFails(getDoc(doc(courier,'webhookEventos/wh-0001')));
  await assertFails(getDoc(doc(other,'acessos/loja-1')));
  await assertFails(updateDoc(doc(other,'acessos/loja-2'),{papel:'adm'}));
});

test('garçom lê só mesas/comandas/cardápio da própria loja e não escreve direto',async()=>{
  await env.withSecurityRulesDisabled(async c=>{
    const d=c.firestore();
    await setDoc(doc(d,'acessos/garcom-1'),{papel:'garcom',ativo:true,entidadeId:'garcom-0001',estabelecimentoId:'store-0001'});
    await setDoc(doc(d,'garcons/garcom-0001'),{estabelecimentoId:'store-0001',nome:'Ana',ativo:true});
    await setDoc(doc(d,'mesas/mesa-1'),{estabelecimentoId:'store-0001',numero:1,status:'livre'});
    await setDoc(doc(d,'mesas/mesa-2'),{estabelecimentoId:'store-0002',numero:1,status:'livre'});
    await setDoc(doc(d,'comandasMesa/comanda-1'),{estabelecimentoId:'store-0001',mesaNumero:1,status:'aberta'});
    await setDoc(doc(d,'pedidosMesa/pedido-mesa-1'),{estabelecimentoId:'store-0001',mesaNumero:1,status:'novo'});
    await setDoc(doc(d,'cardapios/store-0001'),{dados:{produtos:[]}});
    await setDoc(doc(d,'cardapios/store-0002'),{dados:{produtos:[]}});
  });
  const garcom=db('garcom-1');
  await assertSucceeds(getDocs(query(collection(garcom,'mesas'),where('estabelecimentoId','==','store-0001'))));
  await assertFails(getDoc(doc(garcom,'mesas/mesa-2')));
  await assertSucceeds(getDoc(doc(garcom,'comandasMesa/comanda-1')));
  await assertSucceeds(getDoc(doc(garcom,'pedidosMesa/pedido-mesa-1')));
  await assertFails(getDoc(doc(garcom,'cardapios/store-0001'))); // projeção enxuta via obterSalaoGarcom
  await assertFails(getDoc(doc(garcom,'estabelecimentos/store-0001')));
  await assertFails(getDoc(doc(garcom,'pedidosFinanceiro/pedido-1')));
  await assertFails(getDoc(doc(garcom,'cardapios/store-0002')));
  await assertFails(getDoc(doc(garcom,'pagamentosOnline/pag-0001')));
  await assertFails(setDoc(doc(garcom,'mesas/mesa-9'),{estabelecimentoId:'store-0001',numero:9}));
  await assertFails(updateDoc(doc(garcom,'comandasMesa/comanda-1'),{status:'fechada'}));
});
