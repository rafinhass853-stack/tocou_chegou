// Painel Mercado Pago: normaliza respostas reais da API (payments search,
// users/me, balance quando liberado) sem inventar número. Centavos inteiros.
const cents=v=>Math.round(Number(v||0)*100);
function paymentRow(p){
  const det=p.transaction_details||{},fees=Array.isArray(p.fee_details)?p.fee_details:[];
  return {id:String(p.id||''),status:String(p.status||''),statusDetalhe:String(p.status_detail||''),
    metodo:String(p.payment_method_id||''),tipo:String(p.payment_type_id||''),
    criadoEm:p.date_created||null,aprovadoEm:p.date_approved||null,liberacaoEm:p.money_release_date||null,
    totalCentavos:cents(det.total_paid_amount??p.transaction_amount),liquidoCentavos:cents(det.net_received_amount),
    taxasCentavos:fees.reduce((s,f)=>s+cents(f.amount),0),parcelas:Number(p.installments||1),
    referencia:String(p.external_reference||''),descricao:String(p.description||'').slice(0,120)};
}
function summarize(rows,now=Date.now()){
  const ok=rows.filter(r=>r.status==='approved'),sum=(a,k)=>a.reduce((s,r)=>s+r[k],0);
  const liberado=ok.filter(r=>r.liberacaoEm&&Date.parse(r.liberacaoEm)<=now);
  const aLiberar=ok.filter(r=>!r.liberacaoEm||Date.parse(r.liberacaoEm)>now);
  const estornado=rows.filter(r=>['refunded','charged_back','cancelled'].includes(r.status));
  const porDia={};ok.forEach(r=>{const d=String(r.aprovadoEm||r.criadoEm||'').slice(0,10);if(d)porDia[d]=(porDia[d]||0)+r.liquidoCentavos});
  return {aprovadosQtd:ok.length,brutoCentavos:sum(ok,'totalCentavos'),liquidoCentavos:sum(ok,'liquidoCentavos'),
    taxasCentavos:sum(ok,'taxasCentavos'),liberadoCentavos:sum(liberado,'liquidoCentavos'),
    aLiberarCentavos:sum(aLiberar,'liquidoCentavos'),proximaLiberacao:aLiberar.map(r=>r.liberacaoEm).filter(Boolean).sort()[0]||null,
    estornadosQtd:estornado.length,estornadoCentavos:sum(estornado,'liquidoCentavos'),
    pendentesQtd:rows.filter(r=>['pending','in_process','authorized'].includes(r.status)).length,
    porDia:Object.entries(porDia).sort().slice(-14).map(([dia,liquidoCentavos])=>({dia,liquidoCentavos}))};
}
function balanceView(b){
  if(!b||typeof b!=='object')return null;
  const disp=b.available_balance??b.availableBalance,pend=b.unavailable_balance??b.pending_balance;
  if(disp==null&&pend==null)return null;
  return {disponivelCentavos:disp==null?null:cents(disp),indisponivelCentavos:pend==null?null:cents(pend),moeda:String(b.currency_id||'BRL')};
}
// Só transação real da plataforma: external_reference precisa ser um
// pedido nosso daquela loja. Movimentação pessoal da conta MP conectada
// (sem referência nossa) nunca entra como pedido/valor da loja.
function onlyPlatformRows(rows,pedidoIds){const ids=new Set([...pedidoIds].map(String));return rows.filter(r=>r.referencia&&ids.has(String(r.referencia)))}
module.exports={paymentRow,summarize,balanceView,cents,onlyPlatformRows};
