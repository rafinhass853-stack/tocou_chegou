// Resumo financeiro da loja a partir dos pagamentos online dela.
// "Recebido do cliente" = pagamento aprovado (webhook confirmado).
// "A receber na conta MP" = parte da loja dos aprovados; a liberação do
// saldo segue o prazo da conta Mercado Pago da loja — esta tela mostra o
// status registrado/webhook, não confirma saldo já liberado.
export function summarizeStorePayments(rows){
  const pagos=rows.filter(x=>x.status==='pago');
  const pendentes=rows.filter(x=>['pendente','criando'].includes(x.status));
  const sum=(list,k)=>list.reduce((n,x)=>n+Number(x[k]||0),0);
  return {
    pagosQtd:pagos.length,
    recebidoClienteCentavos:sum(pagos,'totalCentavos'),
    aReceberLojaCentavos:sum(pagos,'parteLojaCentavos'),
    taxaPlataformaCentavos:sum(pagos,'taxaPlataformaCentavos'),
    taxaGatewayCentavos:sum(pagos,'taxaGatewayCentavos'),
    pendentesQtd:pendentes.length,
    pendenteCentavos:sum(pendentes,'totalCentavos'),
  };
}
export function storePaymentsCsv(rows,fmtDate){
  const esc=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const head=['Data','Pedido','Metodo','Total cliente (centavos)','Parte loja (centavos)','Taxa plataforma (centavos)','Taxa gateway (centavos)','Status','Webhook'];
  const lines=rows.map(x=>[fmtDate(x.criadoEm),String(x.pedidoId||'').slice(-8),x.metodo||'',x.totalCentavos||0,x.parteLojaCentavos||0,x.taxaPlataformaCentavos||0,x.taxaGatewayCentavos||0,x.status||'',x.webhookStatus||(x.status==='pago'?'confirmado':'aguardando')].map(esc).join(';'));
  return [head.map(esc).join(';'),...lines].join('\n');
}
