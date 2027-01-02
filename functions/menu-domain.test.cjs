const {test}=require('node:test'),a=require('node:assert/strict'),M=require('./menu-domain.cjs');
const product={id:'produto-01',nome:'Almoço',descricao:'Arroz e feijão',categoria:'Pratos',precoCentavos:2200,imagem:'foto-0001',ativo:true};
const combo={id:'combo-0001',nome:'Almoço duplo',precoCentavos:4000,ativo:true,componentes:[{produtoId:product.id,quantidade:2}]};
const promo={id:'promo-0001',nome:'Oferta',tipo:'combo',alvoId:combo.id,precoCentavos:3400,inicio:'2026-12-01',fim:'2027-01-31',horaInicio:'10:00',horaFim:'14:00',dias:[1,2],ativo:true};
const base={nome:'Restaurante teste',slug:'restaurante-teste',cor:'#AABBCC',cadastroClientes:true,contato:'(16) 99999-9999',pagamentos:['pix_online','debito_online','cartao_online'],produtos:[product],combos:[combo],promocoes:[promo]};
test('cardápio valida preços, composição, datas, referências e conteúdo público',()=>{
 const m=M.menu(base);const p=M.projection(m,new Map([['foto-0001','https://example.com/foto.jpg']]));
 a.equal(p.produtos[0].imagemUrl,'https://example.com/foto.jpg');a.equal(p.combos[0].componentes[0].nome,'Almoço');a.equal(p.promocoes[0].precoCentavos,3400);
 a.equal(M.projection(M.menu({...base,produtos:[{...product,ativo:false}]}),new Map()).combos.length,0);
 a.throws(()=>M.menu({...base,produtos:[{...product,precoCentavos:0}]}));
 a.throws(()=>M.menu({...base,combos:[{...combo,componentes:[{produtoId:'outro-000',quantidade:1}]}]}));
 a.throws(()=>M.menu({...base,promocoes:[{...promo,precoCentavos:4500}]}));
 a.throws(()=>M.menu({...base,promocoes:[{...promo,inicio:'2026-02-30'}]}));
 a.equal(M.menu({...base,cadastroClientes:true,contato:''}).cadastroClientes,false);
 a.deepEqual(M.menu({...base,pagamentos:['numero-cartao']}).pagamentos,['pix_online','debito_online','cartao_online']);
});
test('mensalidade fixa e validade de mês civil com ajuste de fim do mês',()=>{
 a.equal(M.planoCentavos,12990);a.equal(new Date(M.nextMonth(Date.parse('2027-01-31T15:00:00Z'))).toISOString(),'2027-02-28T15:00:00.000Z');
 a.equal(M.planActive({ativo:true,venceEm:{toMillis:()=>1000}},999),true);a.equal(M.planActive({ativo:true,venceEm:{toMillis:()=>1000}},1000),false);
});
test('contatos e endereços normalizados sem aceitar dados de cartão',()=>{
 const c=M.customer({nome:'Cliente fictício',tipoContato:'telefone',contato:'(16) 99999-9999',formaPagamento:'pix',enderecos:[{logradouro:'Rua teste',numero:'1',bairro:'Centro',cidade:'Teste',uf:'SP',cep:'12345678',numeroCartao:'4111111111111111'}],numeroCartao:'4111111111111111'});
 a.equal(c.formaPagamento,'pix_online');a.equal(M.customer({...c,formaPagamento:'dinheiro'}).formaPagamento,'');a.equal(c.contato,'5516999999999');a.equal(c.enderecos[0].uf,'SP');a.equal(c.numeroCartao,undefined);a.equal(c.enderecos[0].numeroCartao,undefined);
 a.equal(M.customerId('loja-A',c),M.customerId('loja-A',{...c,contato:'5516999999999'}));a.notEqual(M.customerId('loja-B',c),M.customerId('loja-A',c));
 a.throws(()=>M.customer({...c,formaPagamento:'cartao-123'}));a.throws(()=>M.customer({...c,contato:'123'}));
});
test('promoções respeitam horário de São Paulo e vencimento no cliente',async()=>{
 const {promotionActive,promotionFor}=await import('../src/menuUtils.js');
 // 28/12/2026, segunda-feira, 11:30 em São Paulo.
 a(promotionActive(promo,Date.parse('2026-12-28T14:30:00Z')));a(!promotionActive(promo,Date.parse('2026-12-28T17:00:00Z')));
 a(!promotionActive(promo,Date.parse('2027-02-01T14:30:00Z')));
 a.equal(promotionFor([promo,{...promo,id:'promo-0002',precoCentavos:3200}],'combo',combo.id,Date.parse('2026-12-28T14:30:00Z')).precoCentavos,3200);
});
test('validação de bytes rejeita MIME arbitrário e base64 inválido',()=>{
 a.throws(()=>M.imageData('PHN2Zy8+','image/svg+xml'));a.throws(()=>M.imageData('not!base64','image/jpeg'));
});
test('pedido usa preço do servidor e promoção ativa',()=>{
 const menu={produtos:[{id:'produto-01',nome:'Prato',precoCentavos:2000}],combos:[],promocoes:[{id:'promo-0001',tipo:'produto',alvoId:'produto-01',precoCentavos:1500,ativo:true,dias:[]}]};
 const r=M.orderItems(menu,[{tipo:'produto',id:'produto-01',quantidade:2,precoCentavos:1}]);
 a.equal(r.subtotalCentavos,3000);a.throws(()=>M.orderItems(menu,[{tipo:'produto',id:'x',quantidade:1}]));
});

test('esgotado, adicionais e horário',()=>{const m=M.menu({nome:'Loja',slug:'loja-teste',cor:'#123456',pagamentos:['pix_online'],produtos:[{id:'prod1234',nome:'Pizza',categoria:'Pizzas',precoCentavos:5000,ativo:true,esgotado:false,adicionais:[{id:'adic1234',nome:'Queijo',precoCentavos:800,ativo:true}]}],combos:[],promocoes:[],horario:{pausado:true,mensagemPausa:'Volto já',dias:[]}});a.equal(M.openNow(m.horario).aberto,false);const pub=M.projection(m,new Map());const o=M.orderItems(pub,[{tipo:'produto',id:'prod1234',quantidade:2,adicionais:['adic1234']}]);a.equal(o.subtotalCentavos,11600);pub.produtos[0].esgotado=true;a.throws(()=>M.orderItems(pub,[{tipo:'produto',id:'prod1234',quantidade:1}]),/esgotado/i)});

test('cupom valida escopo, validade, mínimo, limite e desconto no servidor',()=>{
 const c=M.coupon({codigo:' bem10 ',escopo:'loja',tipo:'percentual',valor:10,minimoCentavos:3000,limiteUso:5});
 a.equal(c.codigo,'BEM10');a.equal(M.couponDiscount(c,5000),500);
 a.throws(()=>M.couponDiscount(c,2000),/mínimo/);a.throws(()=>M.couponDiscount({...c,usos:5},5000),/esgotado/);
 a.equal(M.couponDiscount(M.coupon({codigo:'FIXO5',escopo:'plataforma',tipo:'fixo',valorCentavos:500}),300),300);
 a.throws(()=>M.coupon({codigo:'X',escopo:'loja',tipo:'percentual',valor:10}));
});

test('vitrine enxuta não carrega produtos/combos e mantém busca/promoção',()=>{
 const pub={slug:'loja-teste',nome:'Loja',descricao:'x',categoriaLoja:'Pizzas',cidade:'São Carlos/SP',logoUrl:'l',capaUrl:'c',avaliacaoTotal:3,avaliacaoMedia:4.7,publicado:true,producaoAtiva:true,vitrine:true,produtos:[{id:'p1',nome:'Pizza'}],combos:[{id:'c1'}],resumoVitrine:{totalProdutos:1,categoriasProdutos:['Pizzas'],buscaProdutos:'Pizza Pizzas'},promocoes:[{ativo:true,inicio:'2027-01-01',fim:'',horaInicio:'',horaFim:'',dias:[],precoCentavos:100}]};
 const v=M.vitrineProjection(pub);
 a.equal(v.completo,true);a.equal(v.produtos,undefined);a.equal(v.combos,undefined);
 a.equal(v.resumoVitrine.buscaProdutos,'Pizza Pizzas');a.equal(v.promocoes[0].precoCentavos,undefined);
 a.ok(JSON.stringify(v).length<JSON.stringify(pub).length);
});

test('cardápio legado salva: pagamentos antigos normalizam p/ só MP online',()=>{
 const m=M.menu({...base,pagamentos:['pix','dinheiro','credito','vale_refeicao'],cadastroClientes:true,contato:'',cor:'vermelho'});
 a.deepEqual(m.pagamentos,['pix_online','cartao_online']);a.equal(m.cadastroClientes,false);a.equal(m.cor,'#B64324');
 const m2=M.menu({...base,pagamentos:[]});a.deepEqual(m2.pagamentos,['pix_online','debito_online','cartao_online']);
});
