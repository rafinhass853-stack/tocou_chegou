const digits = v => String(v ?? '').replace(/\D/g, '');
const clean = (v, max=160) => typeof v === 'string' ? v.trim().slice(0,max) : '';
function validDocument(value, type) {
  const n=digits(value);
  if (!/^(\d{11}|\d{14})$/.test(n) || /^([0-9])\1+$/.test(n) || (type==='motoboy' && n.length!==11)) return false;
  const calc=(s,weights)=>{const rest=s.split('').reduce((a,d,i)=>a+Number(d)*weights[i],0)%11;return rest<2?0:11-rest};
  if(n.length===11) return calc(n.slice(0,9),[10,9,8,7,6,5,4,3,2])===Number(n[9]) && calc(n.slice(0,10),[11,10,9,8,7,6,5,4,3,2])===Number(n[10]);
  return calc(n.slice(0,12),[5,4,3,2,9,8,7,6,5,4,3,2])===Number(n[12])&&calc(n.slice(0,13),[6,5,4,3,2,9,8,7,6,5,4,3,2])===Number(n[13]);
}
const emailValid = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length<=254 && !e.endsWith('@tocouchegou.app') && !e.endsWith('.invalid');
const loginEmail = document => 'loja.'+require('node:crypto').createHash('sha256').update(digits(document)).digest('hex').slice(0,48)+'@documento.tocouchegou.invalid';
// Telefone BR canônico: 55 + DDD + número (mesma regra do contato do cliente).
// Aceita máscara, +55, 0055 e zero de tronco; devolve null se inválido.
function normalizePhone(value){
  if(typeof value!=='string'&&typeof value!=='number')return null;
  const raw=String(value).trim();
  if(!/^[\d+() .-]+$/.test(raw))return null;
  let n=digits(raw);
  if(n.startsWith('0055'))n=n.slice(2);
  if(n.length===11&&n.startsWith('0'))n=n.slice(1);
  if(n.length===12&&n.startsWith('0'))n=n.slice(1);
  if(n.length===10||n.length===11)n='55'+n;
  return /^55[1-9]\d[2-9]\d{7,8}$/.test(n)?n:null;
}
// Formas legadas em que o celular pode estar gravado (só dígitos, sem máscara):
// canônica, nacional e com zero de tronco. Usado para achar/migrar cadastro antigo.
function phoneVariants(value){
  const n=normalizePhone(value);if(!n)return[];
  const national=n.slice(2);
  return [...new Set([n,national,'0'+national])];
}
// Login do motoboy: e-mail interno derivado do telefone (hash, como o documento
// da loja). O telefone não aparece na credencial nem no token; a senha fica no
// Firebase Auth. Quem sabe o telefone não descobre e-mail real de ninguém.
const courierLoginEmail = phone => {const n=normalizePhone(phone);return n?'motoboy.'+require('node:crypto').createHash('sha256').update('motoboy:'+n).digest('hex').slice(0,48)+'@telefone.tocouchegou.invalid':null};
// Login do cliente: celular ou CPF + senha. A credencial no Firebase Auth é
// sempre derivada do celular (hash, sem expor número/e-mail real); o CPF é
// só um alias que o servidor resolve para a mesma conta.
const waiterLoginEmail = phone => {const n=normalizePhone(phone);return n?'garcom.'+require('node:crypto').createHash('sha256').update('garcom:'+n).digest('hex').slice(0,48)+'@telefone.tocouchegou.invalid':null};
const customerLoginEmail = phone => {const n=normalizePhone(phone);return n?'cliente.'+require('node:crypto').createHash('sha256').update('cliente:'+n).digest('hex').slice(0,48)+'@telefone.tocouchegou.invalid':null};
// Identificador digitado pelo cliente: celular (10/11 dígitos, ou com 55) ou
// CPF (11 dígitos). 11 dígitos puros podem ser os dois: devolve os candidatos
// plausíveis e quem chama resolve pelo cadastro / escolha da pessoa.
function parseCustomerIdentifier(value){
  const raw=typeof value==='string'||typeof value==='number'?String(value).trim():'';
  if(!raw||!/^[\d+() .-]+$/.test(raw))return null;
  const n=digits(raw);
  const cpfFormatado=/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(raw);
  const cpf=n.length===11&&validDocument(n)?n:null;
  const celular=cpfFormatado?null:normalizePhone(raw);
  if(cpfFormatado)return cpf?{tipo:'cpf',cpf,celular:null,ambiguo:false}:null;
  if(celular&&cpf&&n.length===11)return {tipo:'ambiguo',cpf,celular,ambiguo:true};
  if(celular)return {tipo:'celular',cpf:null,celular,ambiguo:false};
  if(cpf)return {tipo:'cpf',cpf,celular:null,ambiguo:false};
  return null;
}
// Placa Mercosul (ABC1D23) e antiga (ABC1234) têm o mesmo formato aceito.
const normalizePlate = v => typeof v==='string'?v.toUpperCase().replace(/[^A-Z0-9]/g,''):'';
const validPlate = v => /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(normalizePlate(v));
const validPassword = v => typeof v==='string' && v.length>=10 && v.length<=128 && v.trim().length>=10 && !/[\x00-\x1f\x7f]/.test(v);
const slug = s => clean(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
const defaultRates={minimoCentavos:800,baseCentavos:500,porKmCentavos:200,paradaExtraCentavos:300,taxaEntregaPlataformaCentavos:100,taxaPedidoCentavos:299,taxaEntregaPropriaCentavos:100};
function ratesValid(r){return Object.keys(defaultRates).every(k=>Number.isSafeInteger(r[k])&&r[k]>=0&&r[k]<=1000000)&&r.minimoCentavos>0}
function quote(meters, stops, rates) {
  if(!Number.isSafeInteger(meters)||meters<=0||meters>300000||!Number.isSafeInteger(stops)||stops<1||stops>10||!ratesValid(rates)) throw Error('Distância, paradas ou tarifa inválida.');
  const total=Math.max(rates.minimoCentavos,rates.baseCentavos+Math.round(meters*rates.porKmCentavos/1000)+(stops-1)*rates.paradaExtraCentavos);
  const fee=Math.min(total,rates.taxaEntregaPlataformaCentavos);
  return {distanciaMetros:meters,totalCentavos:total,taxaCentavos:fee,repasseCentavos:total-fee};
}
// Entrega própria da loja: cliente paga a taxa da loja (maior entre a
// taxa mínima configurada e distância x valor por km) + R$1 da plataforma.
// Config legada só com taxaCentavos continua valendo como taxa fixa/mínima.
function ownDeliveryConfig(cfg){
  if(!cfg||cfg.ativa!==true)return null;
  const minima=cfg.taxaMinimaCentavos??cfg.taxaCentavos,porKm=cfg.porKmCentavos??0;
  return safeMoney(minima)&&minima<=100000&&safeMoney(porKm)&&porKm<=100000?{taxaMinimaCentavos:minima,porKmCentavos:porKm}:null;
}
function ownDeliveryFee(cfg,meters){
  const c=ownDeliveryConfig(cfg);if(!c)throw Error('Entrega própria não configurada.');
  if(c.porKmCentavos>0&&(!Number.isSafeInteger(meters)||meters<=0||meters>300000))throw Error('Não consegui calcular a distância para a taxa por km da loja. Confira o endereço ou escolha retirada.');
  return Math.max(c.taxaMinimaCentavos,Math.round((meters||0)*c.porKmCentavos/1000));
}
const transitions={aceita:['coletada'],coletada:['em_transporte'],em_transporte:['entregue']};
function canTransition(from,to){return transitions[from]?.includes(to)===true}
function validId(s){return typeof s==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(s)}
function safeMoney(v){return Number.isSafeInteger(v)&&v>=0&&v<=1000000000}
function available(balance,charge){return safeMoney(balance)&&safeMoney(charge)&&balance>=charge}
function presenceFresh(row,now=Date.now()){return row?.online===true&&row.atualizadoEm?.toMillis?.()>now-120000}
// PIN de entrega: 6 dígitos de fonte criptográfica, guardado só como hash
// fora do documento legível pela loja/motoboy. Tentativas têm trava temporal.
function deliveryPin(){return String(require('node:crypto').randomInt(100000,1000000))}
function deliveryPinHash(orderId,pin){return require('node:crypto').createHash('sha256').update('pin-entrega:'+String(orderId)+':'+String(pin||'')).digest('hex')}
function deliveryPinMatches(orderId,pin,hash,legacyPin){
  const given=String(pin||'');
  if(!/^\d{4,6}$/.test(given))return false;
  if(hash){const a=Buffer.from(deliveryPinHash(orderId,given)),b=Buffer.from(String(hash));return a.length===b.length&&require('node:crypto').timingSafeEqual(a,b)}
  return !!legacyPin&&given===String(legacyPin);
}
function pinAttemptState(row={},nowMs=Date.now()){
  const lockedUntil=Number(row.pinBloqueadoAteMs)||0;
  return {bloqueado:lockedUntil>nowMs,tentativas:Number(row.pinTentativas)||0,bloqueadoAteMs:lockedUntil};
}
// Elegibilidade mínima também do motoboy próprio: adulto/documentação
// conferida pela loja, CNH categoria A vigente e placa válida.
function courierEligible(row={},nowMs=Date.now()){
  const validade=String(row.cnhValidade||'');
  return row.ativo!==false&&row.elegibilidadeVerificada===true&&validDocument(row.cpf||row.documentoNorm,'motoboy')&&String(row.cnhCategoria||'').toUpperCase().includes('A')&&/^\d{4}-\d{2}-\d{2}$/.test(validade)&&new Date(validade+'T23:59:59-03:00').getTime()>nowMs&&validPlate(row.placa);
}
// Bypass de anexos só existe em emulador/projeto demo; produção nunca.
function testBypassAllowed(env=process.env){return env.FUNCTIONS_EMULATOR==='true'||String(env.GCLOUD_PROJECT||'').startsWith('demo-')}
module.exports={deliveryPin,deliveryPinHash,deliveryPinMatches,pinAttemptState,courierEligible,testBypassAllowed,digits,clean,validDocument,emailValid,loginEmail,normalizePhone,phoneVariants,courierLoginEmail,waiterLoginEmail,customerLoginEmail,parseCustomerIdentifier,normalizePlate,validPlate,validPassword,slug,defaultRates,ratesValid,quote,ownDeliveryConfig,ownDeliveryFee,canTransition,validId,safeMoney,available,presenceFresh};
