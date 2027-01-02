const D=require('./domain.cjs');
const {createHash}=require('node:crypto');
const fail=m=>{throw new Error(m)};
const check=(ok,m)=>{if(!ok)fail(m)};
const str=(v,max,label,required=false)=>{
  const x=typeof v==='string'?v.trim():'';
  check(x.length<=max&&(!required||x.length>0),label+' inválido.');return x;
};
const slug=v=>{const s=str(v,64,'Link',true);check(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(s),'Use um link de 3 a 64 letras minúsculas, números e hífens.');return s};
const uid=v=>{check(typeof v==='string'&&/^[a-zA-Z0-9_-]{8,80}$/.test(v),'Identificador inválido.');return v};
const img=v=>v?uid(v):'';
const cents=v=>{check(Number.isSafeInteger(v)&&v>0&&v<=10000000,'Informe um preço positivo de até R$ 100.000,00.');return v};
const flag=v=>v===true;
const paymentMethods=['pix_online','debito_online','cartao_online'];
const legacyPaymentMethods=['pix','dinheiro','credito','debito','vale_refeicao','vale_alimentacao'];
const planoCentavos=12990;
function nextMonth(ms){
  const d=new Date(ms),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);
  const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  d.setUTCDate(Math.min(day,last));return d.getTime();
}
const planActive=(p,ms=Date.now())=>p?.ativo===true&&p.venceEm?.toMillis?.()>ms;
const list=(v,max,name)=>{check(Array.isArray(v)&&v.length<=max,'Limite de '+max+' '+name+'.');return v};
const distinct=(rows,label)=>{check(new Set(rows.map(x=>x.id)).size===rows.length,'Identificadores duplicados em '+label+'.');return rows};
const validDate=v=>{if(!v)return '';check(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v,'Data inválida.');return v};
const validTime=v=>{if(!v)return '';check(typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v),'Horário inválido.');return v};
function normalizeContact(tipo,value){
  check(tipo==='telefone'||tipo==='email','Tipo de contato inválido.');
  const raw=str(value,254,'Contato',true);
  if(tipo==='email'){const email=raw.toLowerCase();check(D.emailValid(email),'E-mail inválido.');return email}
  const n=D.normalizePhone(raw);
  check(n,'Informe um telefone brasileiro com DDD.');return n;
}
function menu(raw){
  check(raw&&typeof raw==='object','Cardápio inválido.');
  const nome=str(raw.nome,100,'Nome do cardápio',true),link=slug(raw.slug);
  const corRaw=String(raw.cor||'#B64324').toUpperCase();
  const cor=/^#[0-9A-F]{6}$/.test(corRaw)?corRaw:'#B64324';
  // Cardápios importados/legados podem trazer contato fora do padrão ou
  // cadastro de clientes ligado sem telefone: isso não pode travar a
  // edição de produtos/promoções. Normaliza em vez de rejeitar o salvamento.
  let publicContact='';try{publicContact=raw.contato?normalizeContact('telefone',raw.contato):''}catch{publicContact=''}
  const cadastroClientes=flag(raw.cadastroClientes)&&!!publicContact;
  // Só Mercado Pago online: formas legadas (pix direto, dinheiro, cartão na
  // entrega, vale) são convertidas/descartadas ao salvar, sem bloquear a loja.
  const legacyMap={pix:'pix_online',debito:'debito_online',credito:'cartao_online',dinheiro:'',vale_refeicao:'',vale_alimentacao:''};
  const pagamentosRaw=list(raw.pagamentos||[],12,'formas de pagamento');
  const pagamentos=[...new Set(pagamentosRaw.map(x=>legacyMap[x]??x).filter(x=>paymentMethods.includes(x)))];
  if(!pagamentos.length)pagamentos.push(...paymentMethods);
  const produtos=distinct(list(raw.produtos,400,'produtos').map(p=>({
    id:uid(p.id),nome:str(p.nome,90,'Nome do produto',true),descricao:str(p.descricao,300,'Descrição do produto'),categoria:str(p.categoria,40,'Categoria',true),
    precoCentavos:cents(p.precoCentavos),imagem:img(p.imagem),ativo:flag(p.ativo),destaque:flag(p.destaque),esgotado:flag(p.esgotado),adicionais:distinct(list(p.adicionais||[],20,'adicionais').map(a=>({id:uid(a.id),nome:str(a.nome,60,'Nome do adicional',true),precoCentavos:cents(a.precoCentavos),ativo:a.ativo!==false})),'adicionais')
  })),'produtos');
  const productMap=new Map(produtos.map(p=>[p.id,p]));
  const combos=distinct(list(raw.combos,20,'combos').map(c=>{
    const componentes=list(c.componentes,12,'itens por combo').map(x=>{
      check(productMap.has(x.produtoId),'Selecione um produto cadastrado no combo.');
      check(Number.isSafeInteger(x.quantidade)&&x.quantidade>=1&&x.quantidade<=20,'Quantidade inválida no combo.');
      return {produtoId:x.produtoId,quantidade:x.quantidade};
    });
    check(componentes.length>0&&new Set(componentes.map(x=>x.produtoId)).size===componentes.length,'O combo precisa de itens distintos.');
    return {id:uid(c.id),nome:str(c.nome,90,'Nome do combo',true),descricao:str(c.descricao,300,'Descrição do combo'),precoCentavos:cents(c.precoCentavos),imagem:img(c.imagem),ativo:flag(c.ativo),componentes};
  }),'combos');
  const comboMap=new Map(combos.map(x=>[x.id,x]));
  const promocoes=distinct(list(raw.promocoes,30,'promoções').map(p=>{
    check(['produto','combo'].includes(p.tipo),'Tipo de promoção inválido.');
    const alvo=(p.tipo==='produto'?productMap:comboMap).get(p.alvoId);
    check(alvo,'Selecione um item cadastrado para a promoção.');
    const precoCentavos=cents(p.precoCentavos);check(precoCentavos<alvo.precoCentavos,'O preço promocional deve ser menor que o preço normal.');
    const inicio=validDate(p.inicio),fim=validDate(p.fim),horaInicio=validTime(p.horaInicio),horaFim=validTime(p.horaFim);
    check(!inicio||!fim||inicio<=fim,'A data final deve ser igual ou posterior à inicial.');
    check((!horaInicio&&!horaFim)||(horaInicio&&horaFim&&horaInicio<horaFim),'Informe os dois horários; a faixa deve estar dentro do mesmo dia.');
    const dias=list(p.dias,7,'dias da semana');check(dias.every(n=>Number.isInteger(n)&&n>=0&&n<=6)&&new Set(dias).size===dias.length,'Dias da semana inválidos.');
    return {id:uid(p.id),nome:str(p.nome,90,'Nome da promoção',true),descricao:str(p.descricao,220,'Condições'),tipo:p.tipo,alvoId:p.alvoId,precoCentavos,inicio,fim,horaInicio,horaFim,dias:[...dias].sort(),ativo:flag(p.ativo)};
  }),'promoções');
  const horarioRaw=raw.horario||{};const horario={pausado:flag(horarioRaw.pausado),mensagemPausa:str(horarioRaw.mensagemPausa,120,'Mensagem de pausa'),dias:list(horarioRaw.dias||[],7,'dias de funcionamento').map(d=>{check(Number.isInteger(d?.dia)&&d.dia>=0&&d.dia<=6,'Dia inválido.');const abre=validTime(d.abre),fecha=validTime(d.fecha);check((!abre&&!fecha)||(abre&&fecha&&abre!==fecha),'Horário inválido.');return{dia:d.dia,abre,fecha}})};return {nome,slug:link,descricao:str(raw.descricao,260,'Descrição'),cor,logo:img(raw.logo),capa:img(raw.capa),contato:publicContact,cadastroClientes,pagamentos,produtos,combos,promocoes,horario,tempoPreparoMinutos:Math.min(180,Math.max(5,Number(raw.tempoPreparoMinutos)||30))};
}
const mediaIds=m=>[...new Set([m?.logo,m?.capa,...(m?.produtos||[]).map(x=>x.imagem),...(m?.combos||[]).map(x=>x.imagem)].filter(Boolean))];
function projection(m,urls){
  const image=i=>i?urls.get(i)||'':'';
  const produtos=m.produtos.filter(p=>p.ativo).map(({imagem,ativo,...p})=>({...p,adicionais:(p.adicionais||[]).filter(a=>a.ativo),imagemUrl:image(imagem)}));
  const productMap=new Map(produtos.map(x=>[x.id,x]));
  const combos=m.combos.filter(c=>c.ativo&&c.componentes.every(x=>productMap.has(x.produtoId))).map(({imagem,ativo,componentes,...c})=>({...c,imagemUrl:image(imagem),componentes:componentes.map(x=>({nome:productMap.get(x.produtoId).nome,quantidade:x.quantidade}))}));
  const comboIds=new Set(combos.map(c=>c.id));
  const promocoes=m.promocoes.filter(p=>p.ativo&&(p.tipo==='produto'?productMap.has(p.alvoId):comboIds.has(p.alvoId))).map(({ativo,...p})=>p);
  const resumoVitrine={totalProdutos:produtos.length,categoriasProdutos:[...new Set(produtos.map(x=>x.categoria).filter(Boolean))].slice(0,30),buscaProdutos:produtos.map(x=>x.nome+' '+x.categoria).join(' ').slice(0,4000)};
  return {resumoVitrine,nome:m.nome,slug:m.slug,descricao:m.descricao,cor:m.cor,logoUrl:image(m.logo),capaUrl:image(m.capa),contato:m.contato,cadastroClientes:m.cadastroClientes,pagamentos:m.pagamentos,produtos,combos,promocoes,horario:m.horario||{pausado:false,dias:[]},tempoPreparoMinutos:m.tempoPreparoMinutos||30};
}
function address(a){
  const uf=str(a.uf,2,'UF',true).toUpperCase();check(/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(uf),'UF inválida.');
  const cep=a.cep?D.digits(a.cep):'';check(!cep||cep.length===8,'CEP inválido.');
  return {rotulo:str(a.rotulo,35,'Identificação do endereço')||'Endereço',logradouro:str(a.logradouro,120,'Rua',true),numero:str(a.numero,15,'Número',true),bairro:str(a.bairro,80,'Bairro',true),cidade:str(a.cidade,80,'Cidade',true),uf,cep,complemento:str(a.complemento,80,'Complemento')};
}
function customer(raw,maxAddresses=5){
  check(raw&&typeof raw==='object','Cadastro inválido.');
  const enderecos=list(raw.enderecos||[],maxAddresses,'endereços').map(address);
  const legacyMap={pix:'pix_online',debito:'debito_online',credito:'cartao_online',dinheiro:'',vale_refeicao:'',vale_alimentacao:''};
  const formaPagamento=legacyMap[raw.formaPagamento]??raw.formaPagamento??'';check(!formaPagamento||paymentMethods.includes(formaPagamento),'Forma de pagamento inválida.');
  return {nome:str(raw.nome,100,'Nome',true),tipoContato:raw.tipoContato,contato:normalizeContact(raw.tipoContato,raw.contato),enderecos,formaPagamento};
}
const hash=v=>createHash('sha256').update(v).digest('hex');
const customerId=(store,c)=>hash(store+':'+c.tipoContato+':'+c.contato);
function customerCounts(c){
  return {total:c?1:0,pendentes:c?.status==='pendente'?1:0,confirmados:c?.status==='confirmado'?1:0,inativos:c?.status==='inativo'?1:0,publicos:c?.origem==='cardapio'?1:0,manuais:c?.origem==='manual'?1:0,marketing:c?.status==='confirmado'&&c?.marketingAutorizado===true?1:0,comEndereco:c?.enderecos?.length>0?1:0,...Object.fromEntries([...paymentMethods,...legacyPaymentMethods].map(k=>['pagamento_'+k,c?.formaPagamento===k?1:0]))};
}
function imageData(base64,mime){
  check(typeof base64==='string'&&base64.length>0&&base64.length<=1050000&&/^[A-Za-z0-9+/]+={0,2}$/.test(base64),'Imagem inválida ou muito grande.');
  const b=Buffer.from(base64,'base64');
  check(b.length>=12&&b.length<=750000,'Imagem deve ter até 750 KB.');
  const jpeg=mime==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255&&b.at(-2)===255&&b.at(-1)===217;
  const webp=mime==='image/webp'&&b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP'&&b.readUInt32LE(4)+8===b.length;
  check(jpeg||webp,'Envie uma imagem JPG ou WebP válida.');
  return {buffer:b,ext:jpeg?'jpg':'webp',mime};
}
// Projeção enxuta da vitrine (coleção vitrinePublica): só o que a página
// inicial mostra/busca. O cardápio completo continua em cardapiosPublicos;
// a vitrine não baixa produtos/combos de cada loja a cada visita.
function vitrineProjection(pub){
  const promocoes=(pub.promocoes||[]).map(x=>({ativo:x.ativo!==false,inicio:x.inicio||'',fim:x.fim||'',horaInicio:x.horaInicio||'',horaFim:x.horaFim||'',dias:x.dias||[]}));
  return {completo:true,slug:pub.slug,nome:pub.nome,descricao:pub.descricao||'',categoriaLoja:pub.categoriaLoja||'',cidade:pub.cidade||'',logoUrl:pub.logoUrl||'',capaUrl:pub.capaUrl||'',avaliacaoTotal:pub.avaliacaoTotal||0,avaliacaoMedia:pub.avaliacaoMedia||0,resumoVitrine:pub.resumoVitrine||{totalProdutos:(pub.produtos||[]).length,categoriasProdutos:[],buscaProdutos:''},promocoes,publicado:pub.publicado===true,producaoAtiva:pub.producaoAtiva===true,vitrine:pub.vitrine===true};
}
module.exports={paymentMethods,planoCentavos,nextMonth,planActive,menu,slug,uid,mediaIds,projection,vitrineProjection,customer,customerId,customerCounts,hash,imageData,normalizeContact};

function localNow(time=Date.now()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'short'}).formatToParts(new Date(time));
  const o=Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return {date:o.year+'-'+o.month+'-'+o.day,time:o.hour+':'+o.minute,day:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(o.weekday)};
}
const promotionActive=(p,ms=Date.now())=>{const n=localNow(ms);return p.ativo!==false&&(!p.inicio||n.date>=p.inicio)&&(!p.fim||n.date<=p.fim)&&(!p.dias?.length||p.dias.includes(n.day))&&(!p.horaInicio||n.time>=p.horaInicio)&&(!p.horaFim||n.time<p.horaFim)};
// Preço sempre do cardápio publicado no servidor; cliente só manda tipo/id/quantidade.
function orderItems(menu,raw,ms=Date.now()){
  const rows=list(raw,50,'itens do pedido');check(rows.length>0,'Carrinho vazio.');
  const seen=new Set();let subtotalCentavos=0;
  const itens=rows.map(r=>{
    check(['produto','combo'].includes(r?.tipo),'Item inválido.');
    const key=r.tipo+':'+r.id;check(!seen.has(key),'Item duplicado no carrinho.');seen.add(key);
    check(Number.isSafeInteger(r.quantidade)&&r.quantidade>=1&&r.quantidade<=50,'Quantidade inválida.');
    const item=(r.tipo==='produto'?menu.produtos:menu.combos).find(x=>x.id===r.id);
    check(item&&item.esgotado!==true,'Item esgotado: '+(item?.nome||r.id||''));const adicionais=list(r.adicionais||[],20,'adicionais do item').map(id=>{const a=(item.adicionais||[]).find(x=>x.id===id&&x.ativo!==false);check(a,'Adicional indisponível.');return{id:a.id,nome:a.nome,precoCentavos:a.precoCentavos}});check(new Set(adicionais.map(a=>a.id)).size===adicionais.length,'Adicional duplicado.');
    const promo=(menu.promocoes||[]).filter(p=>p.tipo===r.tipo&&p.alvoId===r.id&&promotionActive(p,ms)).sort((a,b)=>a.precoCentavos-b.precoCentavos)[0];
    const precoCentavos=(promo?promo.precoCentavos:item.precoCentavos)+adicionais.reduce((n,a)=>n+a.precoCentavos,0);
    subtotalCentavos+=precoCentavos*r.quantidade;
    return {tipo:r.tipo,id:item.id,nome:item.nome,quantidade:r.quantidade,precoCentavos,subtotalCentavos:precoCentavos*r.quantidade,observacao:str(r.observacao,180,'Observação do item'),adicionais};
  });
  check(subtotalCentavos>0&&subtotalCentavos<=10000000,'Total do pedido inválido.');
  return {itens,subtotalCentavos};
}
module.exports.localNow=localNow;module.exports.promotionActive=promotionActive;module.exports.orderItems=orderItems;

function openNow(horario,ms=Date.now()){if(!horario)return{aberto:true};if(horario.pausado===true)return{aberto:false,motivo:horario.mensagemPausa||'Loja pausada no momento.'};const dias=horario.dias||[];if(!dias.length)return{aberto:true};const n=localNow(ms),d=dias.find(x=>x.dia===n.day);if(!d||!d.abre)return{aberto:false,motivo:'Fechado hoje.'};const dentro=d.abre<d.fecha?(n.time>=d.abre&&n.time<d.fecha):(n.time>=d.abre||n.time<d.fecha);return{aberto:dentro,motivo:dentro?'':'Fora do horário de funcionamento ('+d.abre+'–'+d.fecha+').'}}
module.exports.openNow=openNow;

// Cupom: quem cria define o escopo (loja = só aquela loja; plataforma = ADM, todas).
function coupon(raw){
  check(raw&&typeof raw==='object','Cupom inválido.');
  const codigo=str(raw.codigo,24,'Código do cupom',true).toUpperCase().replace(/\s+/g,'');
  check(/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(codigo),'Código de 3 a 24 letras, números e hífens.');
  check(['loja','plataforma'].includes(raw.escopo),'Escopo do cupom inválido.');
  check(['percentual','fixo'].includes(raw.tipo),'Tipo de desconto inválido.');
  const valor=raw.tipo==='percentual'?Number(raw.valor):raw.valorCentavos;
  check(raw.tipo==='percentual'?(Number.isInteger(valor)&&valor>=1&&valor<=90):(Number.isSafeInteger(valor)&&valor>0&&valor<=1000000),'Valor do desconto inválido.');
  const minimoCentavos=raw.minimoCentavos||0;check(Number.isSafeInteger(minimoCentavos)&&minimoCentavos>=0&&minimoCentavos<=10000000,'Pedido mínimo inválido.');
  const limiteUso=raw.limiteUso||0;check(Number.isSafeInteger(limiteUso)&&limiteUso>=0&&limiteUso<=100000,'Limite de uso inválido.');
  const inicio=validDate(raw.inicio),fim=validDate(raw.fim);check(!inicio||!fim||inicio<=fim,'Validade do cupom inválida.');
  return {codigo,escopo:raw.escopo,tipo:raw.tipo,valor,minimoCentavos,limiteUso,inicio,fim,ativo:raw.ativo!==false,descricao:str(raw.descricao,160,'Descrição do cupom')};
}
function couponDiscount(c,subtotalCentavos,ms=Date.now()){
  check(c&&c.ativo===true,'Cupom indisponível.');
  const n=localNow(ms);check((!c.inicio||n.date>=c.inicio)&&(!c.fim||n.date<=c.fim),'Cupom fora da validade.');
  check(subtotalCentavos>=(c.minimoCentavos||0),'Pedido mínimo do cupom não atingido.');
  check(!c.limiteUso||(c.usos||0)<c.limiteUso,'Cupom esgotado.');
  const desconto=c.tipo==='percentual'?Math.floor(subtotalCentavos*c.valor/100):Math.min(c.valor,subtotalCentavos);
  return Math.min(desconto,subtotalCentavos);
}
module.exports.coupon=coupon;module.exports.couponDiscount=couponDiscount;
