// Cobrança da plataforma e gross-up: líquido do Rafael protegido.
// Provedor escolhido: Mercado Pago, OAuth por loja. Plano B documentado:
// Pix Payments API (application_fee) + cartão Checkout Pro Preferences
// (marketplace_fee). Orders ficou só p/ histórico/webhook/cancelamento legado.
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
  const fixo=metodo==='pix_online'?g.pixFixoCentavos||0:metodo==='cartao_online'?g.cartaoFixoCentavos||0:0;const total=Math.ceil((baseCentavos+fixo)/(1-bps/10000));
  return {totalCentavos:total,taxaGatewayCentavos:total-baseCentavos};
}
function periodKey(ms=Date.now()){const d=new Date(ms-3*3600000);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')}
const money=c=>(c/100).toFixed(2);
// LEGADO Orders: mantido só p/ ler/cancelar cobranças históricas.
// MP não documenta marketplace_fee/application_fee equivalente em Orders;
// nenhuma cobrança nova nasce por aqui (plano B abaixo).
function mpOrderBody({pedidoId,totalCentavos,marketplaceFeeCentavos=0,metodo,email,baseUrl='https://tocouchegou.web.app',titulo,descricao}){
  const excl={pix_online:['credit_card','debit_card','ticket','atm','prepaid_card','account_money','wallet'],debito_online:['credit_card','bank_transfer','ticket','atm','prepaid_card','account_money','wallet'],cartao_online:['debit_card','bank_transfer','ticket','atm','prepaid_card','account_money','wallet']}[metodo];
  if(!excl)throw Error('Método online inválido.');
  return {type:'online',processing_mode:'manual',capture_mode:'automatic_async',total_amount:money(totalCentavos),external_reference:pedidoId,...(marketplaceFeeCentavos>0?{marketplace_fee:money(marketplaceFeeCentavos)}:{}),expiration_time:'P1D',description:descricao||'Pedido Tocou, Chegou',payer:{email},items:[{title:titulo||('Pedido Tocou, Chegou #'+String(pedidoId).slice(-8)),quantity:1,unit_price:money(totalCentavos)}],config:{online:{success_url:baseUrl+'/',failure_url:baseUrl+'/',pending_url:baseUrl+'/',auto_return:'approved'},payment_method:{not_allowed_types:excl,max_installments:1}}};
}
// LEGADO Pix via Orders: só histórico; cobrança nova usa mpPixPaymentBody.
function mpPixOrderBody({pedidoId,totalCentavos,marketplaceFeeCentavos=0,email,nome}){
  const partes=String(nome||'Cliente').trim().split(/\s+/).filter(Boolean);
  return {type:'online',processing_mode:'automatic',capture_mode:'automatic',total_amount:money(totalCentavos),external_reference:pedidoId,...(marketplaceFeeCentavos>0?{marketplace_fee:money(marketplaceFeeCentavos)}:{}),expiration_time:'PT30M',description:'Pedido Tocou, Chegou',payer:{email,first_name:partes[0]||'Cliente',...(partes.length>1?{last_name:partes.slice(1).join(' ')}:{})},items:[{title:'Pedido Tocou, Chegou #'+String(pedidoId).slice(-8),quantity:1,unit_price:money(totalCentavos)}],transactions:{payments:[{amount:money(totalCentavos),payment_method:{id:'pix',type:'bank_transfer'}}]}};
}
function mpPixData(order){
  const pay=order?.transactions?.payments?.[0],pm=pay?.payment_method||{};
  const td=pay?.point_of_interaction?.transaction_data||pm.point_of_interaction?.transaction_data||{};
  return {pixCopiaCola:String(pm.qr_code||td.qr_code||''),pixQrBase64:String(pm.qr_code_base64||td.qr_code_base64||''),ticketUrl:String(pm.ticket_url||td.ticket_url||order?.checkout_url||''),status:String(order?.status||''),statusDetail:String(order?.status_detail||pay?.status_detail||'')};
}
// Plano B Pix (documentado): POST /v1/payments com token OAuth da loja e
// application_fee = taxa plataforma + gross-up do gateway. A resposta traz
// QR/copia-e-cola em point_of_interaction.transaction_data (mesma tela).
// Pré-requisito externo: loja com chave Pix cadastrada no Mercado Pago.
function mpPixPaymentBody({pedidoId,totalCentavos,applicationFeeCentavos=0,email,nome,notificationUrl,expiraEmIso,tentativa}){
  const partes=String(nome||'Cliente').trim().split(/\s+/).filter(Boolean);
  return {transaction_amount:Number(money(totalCentavos)),description:'Pedido Tocou, Chegou',payment_method_id:'pix',external_reference:pedidoId,...(applicationFeeCentavos>0?{application_fee:Number(money(applicationFeeCentavos))}:{}),...(notificationUrl?{notification_url:notificationUrl}:{}),...(expiraEmIso?{date_of_expiration:expiraEmIso}:{}),payer:{email,first_name:partes[0]||'Cliente',...(partes.length>1?{last_name:partes.slice(1).join(' ')}:{})},metadata:{pedido_id:pedidoId,...(tentativa?{tentativa}:{})}};
}
// Plano B cartão (documentado): Checkout Pro Preferences com token OAuth
// da loja e marketplace_fee = taxa plataforma + gross-up do gateway.
// init_point é o redirect; só crédito OU só débito, 1x, sem boleto/saldo.
// Risco externo: disponibilidade de Preferences na aplicação/conta MP
// precisa ser confirmada em teste real (painel já direcionou p/ Orders).
function mpPreferenceBody({pedidoId,totalCentavos,marketplaceFeeCentavos=0,metodo,email,baseUrl='https://tocouchegou.web.app',notificationUrl,titulo,descricao,tentativa,expiraEmIso}){
  const excl={pix_online:['credit_card','debit_card','ticket','atm','prepaid_card'],debito_online:['credit_card','bank_transfer','ticket','atm','prepaid_card'],cartao_online:['debit_card','bank_transfer','ticket','atm','prepaid_card']}[metodo];
  if(!excl)throw Error('Método online inválido.');
  return {items:[{title:titulo||('Pedido Tocou, Chegou #'+String(pedidoId).slice(-8)),...(descricao?{description:descricao}:{}),quantity:1,currency_id:'BRL',unit_price:Number(money(totalCentavos))}],payer:{email},external_reference:pedidoId,...(marketplaceFeeCentavos>0?{marketplace_fee:Number(money(marketplaceFeeCentavos))}:{}),payment_methods:{excluded_payment_types:excl.map(id=>({id})),excluded_payment_methods:[{id:'account_money'}],installments:1,default_installments:1},back_urls:{success:baseUrl+'/',failure:baseUrl+'/',pending:baseUrl+'/'},auto_return:'approved',...(notificationUrl?{notification_url:notificationUrl}:{}),...(expiraEmIso?{expires:true,expiration_date_to:expiraEmIso}:{}),metadata:{pedido_id:pedidoId,...(tentativa?{tentativa}:{})}};
}
// QR Pix da Payments API (e compatível com o formato legado de Orders).
function mpPixPaymentData(payment){
  const td=payment?.point_of_interaction?.transaction_data||{};
  const legado=mpPixData(payment);
  return {pixCopiaCola:String(td.qr_code||legado.pixCopiaCola||''),pixQrBase64:String(td.qr_code_base64||legado.pixQrBase64||''),ticketUrl:String(td.ticket_url||legado.ticketUrl||''),status:String(payment?.status||''),statusDetail:String(payment?.status_detail||'')};
}
const centsOf=v=>v==null||v===''||!Number.isFinite(Number(v))?null:Math.round(Number(v)*100);
// Fees reais relidas do payment: application_fee (plataforma+gross-up),
// mercadopago_fee (gateway) e líquido do vendedor. Sem inventar: ausente=null.
function mpPaymentFees(payment){
  const fees=Array.isArray(payment?.fee_details)?payment.fee_details:[];
  const porTipo=t=>{const f=fees.find(x=>x?.type===t);return f?centsOf(f.amount):null};
  return {applicationFeeCentavos:porTipo('application_fee')??centsOf(payment?.application_fee),mercadopagoFeeCentavos:porTipo('mercadopago_fee'),netReceivedCentavos:centsOf(payment?.transaction_details?.net_received_amount),totalPaidCentavos:centsOf(payment?.transaction_details?.total_paid_amount)};
}
// Validação do payment relido no webhook antes de confirmar: referência,
// valor exato, coletor (loja OAuth) e, quando exigido (plano B), a fee de
// split presente e batendo com o esperado (tolerância de 1 centavo).
function mpPaymentMatches(payment,{pedidoId,totalCentavos,collectorId,applicationFeeCentavos,exigirFee=false,tentativa}={}){
  if(!payment||String(payment.external_reference||'')!==String(pedidoId||''))return false;
  if(centsOf(payment.transaction_amount)!==totalCentavos)return false;
  if(collectorId&&String(payment.collector_id||'')!==String(collectorId))return false;
  const tentMeta=payment.metadata?.tentativa;
  if(tentativa&&tentMeta!=null&&Number(tentMeta)!==Number(tentativa))return false;
  if(exigirFee&&applicationFeeCentavos>0){
    const fee=mpPaymentFees(payment).applicationFeeCentavos;
    if(fee==null||Math.abs(fee-applicationFeeCentavos)>1)return false;
  }
  return true;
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
module.exports={PAYMENT_METHODS,paymentClaimDecision,mpPaymentOutcome,payoutOutcome,chunk,defaultGateway,gatewayValid,platformFeeCents,grossUp,periodKey,mpOrderBody,mpPixOrderBody,mpPixData,mpPixPaymentBody,mpPreferenceBody,mpPixPaymentData,mpPaymentFees,mpPaymentMatches,mpOrderPaid,recargaValida,pixKeyType,mpPayoutBody,mpWebhookSignatureValid};
