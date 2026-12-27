// Cobrança da plataforma e gross-up do gateway: líquido do Rafael protegido.
const defaultGateway={ativo:false,gateway:'asaas',pixFixoCentavos:215,cartaoBps:299,cartaoFixoCentavos:49,repassarTaxaGateway:true,carteiraPlataforma:''};
function gatewayValid(g){return g&&typeof g.ativo==='boolean'&&g.gateway==='asaas'&&[g.pixFixoCentavos,g.cartaoFixoCentavos].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=100000)&&Number.isSafeInteger(g.cartaoBps)&&g.cartaoBps>=0&&g.cartaoBps<5000&&typeof g.repassarTaxaGateway==='boolean'&&typeof g.carteiraPlataforma==='string'&&g.carteiraPlataforma.length<=100}
function platformFeeCents(taxaPedidoCentavos,taxaEntregaPlataformaCentavos){return taxaPedidoCentavos+taxaEntregaPlataformaCentavos}
// base = total que loja+motoboy+plataforma devem receber líquidos.
// Retorna total cobrado do cliente e taxa do gateway embutida por cima.
function grossUp(baseCentavos,metodo,g=defaultGateway){
  if(!Number.isSafeInteger(baseCentavos)||baseCentavos<=0)throw Error('Valor inválido.');
  if(!g.repassarTaxaGateway)return {totalCentavos:baseCentavos,taxaGatewayCentavos:0};
  if(metodo==='pix_online'){const fee=g.pixFixoCentavos;return {totalCentavos:baseCentavos+fee,taxaGatewayCentavos:fee}}
  if(metodo==='cartao_online'){const total=Math.ceil((baseCentavos+g.cartaoFixoCentavos)/(1-g.cartaoBps/10000));return {totalCentavos:total,taxaGatewayCentavos:total-baseCentavos}}
  throw Error('Método online inválido.');
}
function periodKey(ms=Date.now()){const d=new Date(ms-3*3600000);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')}
module.exports={defaultGateway,gatewayValid,platformFeeCents,grossUp,periodKey};
