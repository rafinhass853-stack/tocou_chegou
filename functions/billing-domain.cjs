// Cobrança da plataforma e gross-up: líquido do Rafael protegido.
// Provedor escolhido: Mercado Pago (split marketplace_fee, OAuth por loja).
// Asaas: somente leitura histórica rotulada; nenhuma escrita nova (Fase 2).
// Taxas editáveis no ADM (bps = % x100).
const defaultGateway={ativo:false,gateway:'mercadopago',pixBps:99,debitoBps:199,cartaoBps:398,pixFixoCentavos:215,cartaoFixoCentavos:0,repassarTaxaGateway:true,carteiraPlataforma:''};
const bpsOk=v=>Number.isSafeInteger(v)&&v>=0&&v<5000;
function gatewayValid(g){return g&&typeof g.ativo==='boolean'&&g.gateway==='mercadopago'&&[g.pixBps??99,g.debitoBps??199,g.cartaoBps].every(bpsOk)&&[g.pixFixoCentavos,g.cartaoFixoCentavos].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=100000)&&typeof g.repassarTaxaGateway==='boolean'&&typeof g.carteiraPlataforma==='string'&&g.carteiraPlataforma.length<=100}
function platformFeeCents(taxaPedidoCentavos,taxaEntregaPlataformaCentavos){return taxaPedidoCentavos+taxaEntregaPlataformaCentavos}
// base = total que loja+motoboy+plataforma devem receber líquidos.
function grossUp(baseCentavos,metodo,g=defaultGateway){
  if(!Number.isSafeInteger(baseCentavos)||baseCentavos<=0)throw Error('Valor inválido.');
  if(!g.repassarTaxaGateway)return {totalCentavos:baseCentavos,taxaGatewayCentavos:0};
  if(g.gateway&&g.gateway!=='mercadopago')throw Error('Pagamento online é somente pelo Mercado Pago.');
  const bps=metodo==='pix_online'?(g.pixBps??99):metodo==='debito_online'?(g.debitoBps??199):metodo==='cartao_online'?g.cartaoBps:null;
  if(bps==null)throw Error('Método online inválido.');
  const total=Math.ceil((baseCentavos+(metodo==='cartao_online'?g.cartaoFixoCentavos||0:0))/(1-bps/10000));
  return {totalCentavos:total,taxaGatewayCentavos:total-baseCentavos};
}
function periodKey(ms=Date.now()){const d=new Date(ms-3*3600000);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')}
const money=c=>(c/100).toFixed(2);
// API de Orders (Checkout Pro): Preferences descontinuada. Split via
// marketplace_fee com token OAuth da loja; retorno em config.online.
function mpOrderBody({pedidoId,totalCentavos,marketplaceFeeCentavos=0,metodo,email,baseUrl='https://tocouchegou.web.app',titulo,descricao}){
  const excl={pix_online:['credit_card','debit_card','ticket','atm','prepaid_card','account_money','wallet'],debito_online:['credit_card','bank_transfer','ticket','atm','prepaid_card','account_money','wallet'],cartao_online:['debit_card','bank_transfer','ticket','atm','prepaid_card','account_money','wallet']}[metodo];
  if(!excl)throw Error('Método online inválido.');
  return {type:'online',processing_mode:'manual',capture_mode:'automatic_async',total_amount:money(totalCentavos),external_reference:pedidoId,...(marketplaceFeeCentavos>0?{marketplace_fee:money(marketplaceFeeCentavos)}:{}),expiration_time:'P1D',description:descricao||'Pedido Tocou, Chegou',payer:{email},items:[{title:titulo||('Pedido Tocou, Chegou #'+String(pedidoId).slice(-8)),quantity:1,unit_price:money(totalCentavos)}],config:{online:{success_url:baseUrl+'/',failure_url:baseUrl+'/',pending_url:baseUrl+'/',auto_return:'approved'},payment_method:{not_allowed_types:excl,max_installments:1}}};
}
// Pix online: order automática (Checkout Transparente via Orders) gera
// QR Code + copia-e-cola na resposta, sem sair da nossa tela. Split igual:
// marketplace_fee com token OAuth da loja.
function mpPixOrderBody({pedidoId,totalCentavos,marketplaceFeeCentavos=0,email,nome}){
  const partes=String(nome||'Cliente').trim().split(/\s+/).filter(Boolean);
  return {type:'online',processing_mode:'automatic',capture_mode:'automatic',total_amount:money(totalCentavos),external_reference:pedidoId,...(marketplaceFeeCentavos>0?{marketplace_fee:money(marketplaceFeeCentavos)}:{}),expiration_time:'PT30M',description:'Pedido Tocou, Chegou',payer:{email,first_name:partes[0]||'Cliente',...(partes.length>1?{last_name:partes.slice(1).join(' ')}:{})},items:[{title:'Pedido Tocou, Chegou #'+String(pedidoId).slice(-8),quantity:1,unit_price:money(totalCentavos)}],transactions:{payments:[{amount:money(totalCentavos),payment_method:{id:'pix',type:'bank_transfer'}}]}};
}
function mpPixData(order){
  const pay=order?.transactions?.payments?.[0],pm=pay?.payment_method||{};
  const td=pay?.point_of_interaction?.transaction_data||pm.point_of_interaction?.transaction_data||{};
  return {pixCopiaCola:String(pm.qr_code||td.qr_code||''),pixQrBase64:String(pm.qr_code_base64||td.qr_code_base64||''),ticketUrl:String(pm.ticket_url||td.ticket_url||order?.checkout_url||''),status:String(order?.status||''),statusDetail:String(order?.status_detail||pay?.status_detail||'')};
}
function mpOrderPaid(order,totalCentavos){
  if(!order)return false;
  const paid=Math.round(Number(order.total_paid_amount||0)*100);
  return (order.status==='processed'||order.status_detail==='accredited')&&paid>=totalCentavos&&Math.round(Number(order.total_amount||0)*100)===totalCentavos;
}
// Recarga de saldo: loja paga valor + taxa gateway (gross-up); saldo credita o valor cheio.
const recargaValida=(v,m)=>Number.isSafeInteger(v)&&v>=1000&&v<=500000&&['pix_online','debito_online','cartao_online'].includes(m);
// Tipo da chave Pix do motoboy p/ Payouts MP.
function pixKeyType(chave){const c=String(chave||'').trim();if(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c))return 'EMAIL';const d=c.replace(/\D/g,'');if(d.length===11&&/^[\d.\-]+$/.test(c))return 'CPF';if(d.length===14&&/^[\d.\-/]+$/.test(c))return 'CNPJ';if(/^\+?55\d{10,11}$/.test(c.replace(/[\s()-]/g,'')))return 'PHONE';if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c))return 'PIX_CODE';return null}
function mpPayoutBody({entregaId,valorCentavos,chavePix,notificationUrl}){const tipo=pixKeyType(chavePix);if(!tipo)throw Error('Chave Pix do motoboy inválida.');const ref=('repasse-'+entregaId).slice(0,50);return {external_reference:ref,description:'Repasse motoboy Tocou Chegou',...(notificationUrl?{config:{notification_url:notificationUrl}}:{}),transactions:[{description:'Entrega Tocou Chegou',type:'pix',pix:{type:tipo,chave:String(chavePix).trim()},amount:{currency:'BRL',value:valorCentavos/100},external_reference:ref}]}}
// Autenticidade do webhook MP: HMAC do manifesto oficial + janela de
// frescor do ts (anti-replay). Sem segredo configurado retorna false; o
// chamador decide (confirmação de pagamento re-consulta a API MP, mas
// evento que altera vínculo sem re-consulta exige assinatura válida).
function mpWebhookSignatureValid(secret,signatureHeader,requestId,dataId,nowMs=Date.now()){
  if(!secret||!signatureHeader)return false;
  const parts=Object.fromEntries(String(signatureHeader).split(',').map(x=>x.trim().split('=')));
  const ts=Number(parts.ts);if(!parts.v1||!Number.isFinite(ts)||ts<=0)return false;
  const tsMs=ts>1e12?ts:ts*1000;
  if(Math.abs(nowMs-tsMs)>15*60000)return false;
  const {createHmac,timingSafeEqual}=require('node:crypto');
  const expected=createHmac('sha256',secret).update('id:'+dataId+';request-id:'+requestId+';ts:'+parts.ts+';').digest('hex');
  return parts.v1.length===expected.length&&timingSafeEqual(Buffer.from(parts.v1),Buffer.from(expected));
}

// Reserva de cobrança POR PEDIDO (não só por método): decide se uma nova
// tentativa pode nascer. `existentes` = docs pagamentosOnline do pedido por
// método. Cobrança pendente/criando/incerta de OUTRO método bloqueia nova
// cobrança pagável simultânea; pago bloqueia tudo; expirada/erro liberam,
// mas tentativa ambígua (incerto/erro) reaproveita a mesma chave de
// idempotência (mesma tentativa) p/ o gateway deduplicar.
const PAYMENT_METHODS=['pix_online','debito_online','cartao_online'];
function paymentClaimDecision(existentes,metodo,nowMs=Date.now()){
  const by=existentes||{};
  for(const m of PAYMENT_METHODS){const e=by[m];if(e?.status==='pago')return {acao:'ja_pago'};}
  const atual=by[metodo]||null;
  const expirado=e=>e?.expiraEmMs!=null&&e.expiraEmMs<=nowMs;
  for(const m of PAYMENT_METHODS){
    if(m===metodo)continue;const e=by[m];if(!e)continue;
    if(e.status==='pendente'&&!expirado(e))return {acao:'bloquear_outro_metodo',metodoAtivo:m};
    if((e.status==='criando'||e.status==='incerto')&&(e.criadoEmMs||0)>nowMs-600000)return {acao:'bloquear_outro_metodo',metodoAtivo:m};
  }
  if(atual?.status==='pendente'&&atual.invoiceUrl&&!expirado(atual)&&!(metodo==='pix_online'&&!atual.pixCopiaCola))return {acao:'reutilizar',existente:atual};
  if((atual?.status==='criando'||atual?.status==='incerto')&&(atual.criadoEmMs||0)>nowMs-600000)return {acao:'aguardar'};
  const reaproveita=atual&&(atual.status==='erro'||atual.status==='incerto');
  return {acao:'criar',tentativa:reaproveita?(atual.tentativa||1):((atual?.tentativa||0)+1),substituir:atual?.status==='pendente'?atual:null};
}
// Resultado financeiro de um payment MP relido na API (webhook): só
// approved confirma; refunded/charged_back/in_mediation viram estados
// próprios — nunca "pago" nem reembolso concluído sem confirmação.
function mpPaymentOutcome(status){
  if(status==='approved')return 'pago';
  if(status==='refunded')return 'reembolsado';
  if(status==='charged_back')return 'contestado';
  if(status==='in_mediation')return 'em_mediacao';
  if(status==='cancelled'||status==='rejected')return 'cancelado_gateway';
  return null;
}
// Payout: requisição aceita != liquidado. Só vira pago/falho com status
// final do provedor conferindo referência e valor; o resto é conservador.
function payoutOutcome(data,esperado){
  if(!data||typeof data!=='object')return null;
  const ref=String(data.external_reference||data.transactions?.[0]?.external_reference||'');
  if(esperado?.referencia&&ref&&ref!==esperado.referencia)return null;
  const valor=data.amount?.value??data.transactions?.[0]?.amount?.value;
  if(esperado?.valorCentavos!=null&&valor!=null&&Math.round(Number(valor)*100)!==esperado.valorCentavos)return null;
  const st=String(data.status||data.transactions?.[0]?.status||'').toLowerCase();
  if(['processed','paid','completed','accredited','approved'].includes(st))return 'pago';
  if(['rejected','failed','cancelled','canceled','error'].includes(st))return 'falho';
  return null;
}
// Fan-out push em lotes dos provedores (FCM multicast <=500, Expo <=100).
function chunk(list,size){const out=[];for(let i=0;i<list.length;i+=size)out.push(list.slice(i,i+size));return out}
module.exports={PAYMENT_METHODS,paymentClaimDecision,mpPaymentOutcome,payoutOutcome,chunk,defaultGateway,gatewayValid,platformFeeCents,grossUp,periodKey,mpOrderBody,mpPixOrderBody,mpPixData,mpOrderPaid,recargaValida,pixKeyType,mpPayoutBody,mpWebhookSignatureValid};
