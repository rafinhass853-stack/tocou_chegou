// Cobrança da plataforma e gross-up: líquido do Rafael protegido.
// Provedor escolhido: Mercado Pago (split marketplace_fee, OAuth por loja).
// Asaas mantido como opção. Taxas editáveis no ADM (bps = % x100).
const defaultGateway={ativo:false,gateway:'mercadopago',pixBps:99,debitoBps:199,cartaoBps:398,pixFixoCentavos:215,cartaoFixoCentavos:0,repassarTaxaGateway:true,carteiraPlataforma:''};
const bpsOk=v=>Number.isSafeInteger(v)&&v>=0&&v<5000;
function gatewayValid(g){return g&&typeof g.ativo==='boolean'&&['mercadopago','asaas'].includes(g.gateway)&&[g.pixBps??99,g.debitoBps??199,g.cartaoBps].every(bpsOk)&&[g.pixFixoCentavos,g.cartaoFixoCentavos].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=100000)&&typeof g.repassarTaxaGateway==='boolean'&&typeof g.carteiraPlataforma==='string'&&g.carteiraPlataforma.length<=100}
function platformFeeCents(taxaPedidoCentavos,taxaEntregaPlataformaCentavos){return taxaPedidoCentavos+taxaEntregaPlataformaCentavos}
// base = total que loja+motoboy+plataforma devem receber líquidos.
function grossUp(baseCentavos,metodo,g=defaultGateway){
  if(!Number.isSafeInteger(baseCentavos)||baseCentavos<=0)throw Error('Valor inválido.');
  if(!g.repassarTaxaGateway)return {totalCentavos:baseCentavos,taxaGatewayCentavos:0};
  if(g.gateway==='asaas'&&metodo==='pix_online'){const fee=g.pixFixoCentavos;return {totalCentavos:baseCentavos+fee,taxaGatewayCentavos:fee}}
  const bps=metodo==='pix_online'?(g.pixBps??99):metodo==='debito_online'?(g.debitoBps??199):metodo==='cartao_online'?g.cartaoBps:null;
  if(bps==null)throw Error('Método online inválido.');
  const total=Math.ceil((baseCentavos+(metodo==='cartao_online'?g.cartaoFixoCentavos||0:0))/(1-bps/10000));
  return {totalCentavos:total,taxaGatewayCentavos:total-baseCentavos};
}
function periodKey(ms=Date.now()){const d=new Date(ms-3*3600000);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')}
const money=c=>(c/100).toFixed(2);
// API de Orders (Checkout Pro): Preferences descontinuada. Split via
// marketplace_fee com token OAuth da loja; retorno em config.online.
function mpOrderBody({pedidoId,totalCentavos,marketplaceFeeCentavos,metodo,email,baseUrl='https://tocouchegou.web.app'}){
  const excl={pix_online:['credit_card','debit_card','ticket','atm','prepaid_card','account_money','wallet'],debito_online:['credit_card','bank_transfer','ticket','atm','prepaid_card','account_money','wallet'],cartao_online:['debit_card','bank_transfer','ticket','atm','prepaid_card','account_money','wallet']}[metodo];
  if(!excl)throw Error('Método online inválido.');
  return {type:'online',processing_mode:'manual',capture_mode:'automatic_async',total_amount:money(totalCentavos),external_reference:pedidoId,marketplace_fee:money(marketplaceFeeCentavos),expiration_time:'P1D',description:'Pedido Tocou, Chegou',payer:{email},items:[{title:'Pedido Tocou, Chegou #'+String(pedidoId).slice(-8),quantity:1,unit_price:money(totalCentavos)}],config:{online:{success_url:baseUrl+'/',failure_url:baseUrl+'/',pending_url:baseUrl+'/',auto_return:'approved'},payment_method:{not_allowed_types:excl,max_installments:1}}};
}
function mpOrderPaid(order,totalCentavos){
  if(!order)return false;
  const paid=Math.round(Number(order.total_paid_amount||0)*100);
  return (order.status==='processed'||order.status_detail==='accredited')&&paid>=totalCentavos&&Math.round(Number(order.total_amount||0)*100)===totalCentavos;
}
module.exports={defaultGateway,gatewayValid,platformFeeCents,grossUp,periodKey,mpOrderBody,mpOrderPaid};
