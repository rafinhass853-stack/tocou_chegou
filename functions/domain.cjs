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
const transitions={aceita:['coletada'],coletada:['em_transporte'],em_transporte:['entregue']};
function canTransition(from,to){return transitions[from]?.includes(to)===true}
function validId(s){return typeof s==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(s)}
function safeMoney(v){return Number.isSafeInteger(v)&&v>=0&&v<=1000000000}
function available(balance,charge){return safeMoney(balance)&&safeMoney(charge)&&balance>=charge}
function presenceFresh(row,now=Date.now()){return row?.online===true&&row.atualizadoEm?.toMillis?.()>now-120000}
module.exports={digits,clean,validDocument,emailValid,loginEmail,validPassword,slug,defaultRates,ratesValid,quote,canTransition,validId,safeMoney,available,presenceFresh};
