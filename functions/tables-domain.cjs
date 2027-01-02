// Domínio puro da gestão de mesas (salão presencial).
// Separado do delivery: comanda de mesa não gera cobrança Mercado Pago nem
// taxa da plataforma por comanda; o pagamento presencial é só registrado
// pela loja. O módulo em si é plano fixo da loja: R$ 99,90/mês.
const fail=m=>{throw new Error(m)};
const check=(ok,m)=>{if(!ok)fail(m)};
const clean=(v,max=180)=>String(v??'').trim().slice(0,max);

function tableConfig(raw={}){
  const taxaServicoPercentual=raw.taxaServicoPercentual==null?10:Number(raw.taxaServicoPercentual);
  check(Number.isFinite(taxaServicoPercentual)&&taxaServicoPercentual>=0&&taxaServicoPercentual<=30,'Taxa de serviço deve ficar entre 0% e 30%.');
  return {
    ativa:raw.ativa!==false,
    taxaServicoPercentual:Math.round(taxaServicoPercentual*100)/100,
    taxaServicoPadrao:raw.taxaServicoPadrao!==false,
  };
}
const TABLES_PLAN_PRICE_CENTS=9990;
const timestampMs=v=>v?.toMillis?v.toMillis():v?.toDate?v.toDate().getTime():Number.isFinite(Number(v))&&Number(v)>0?Number(v):Date.parse(v||'')||null;
function tablesPlanState(raw={},nowMs=Date.now()){
  const vencimentoMs=timestampMs(raw?.vencimentoEm);
  let status=['trial','ativo','inativo'].includes(raw?.status)?raw.status:'inativo';
  if(['trial','ativo'].includes(status)&&vencimentoMs!=null&&vencimentoMs<=nowMs)status='vencido';
  return {status,ativo:['trial','ativo'].includes(status),valorCentavos:TABLES_PLAN_PRICE_CENTS,vencimentoMs};
}
function tablesPlanInput(raw={},nowMs=Date.now(),current={}){
  const acao=String(raw.acao||'');
  check(['ativar','trial','desativar'].includes(acao),'Ação do plano de mesas inválida.');
  if(acao==='desativar')return {acao,status:'inativo',dias:0,vencimentoMs:timestampMs(current?.vencimentoEm),cobrar:false};
  const dias=raw.dias==null?30:Number(raw.dias);
  check(Number.isSafeInteger(dias)&&dias>=1&&dias<=31,'Período do plano deve ficar entre 1 e 31 dias por mensalidade de R$ 99,90.');
  const atual=tablesPlanState(current,nowMs);
  const base=atual.ativo&&atual.vencimentoMs>nowMs?atual.vencimentoMs:nowMs;
  return {acao,status:acao==='trial'?'trial':'ativo',dias,vencimentoMs:base+dias*86400000,cobrar:acao==='ativar'};
}
function tableData(raw={}){
  const numero=Number(raw.numero);
  check(Number.isSafeInteger(numero)&&numero>=1&&numero<=999,'Informe o número da mesa (1 a 999).');
  const capacidade=raw.capacidade==null||raw.capacidade===''?4:Number(raw.capacidade);
  check(Number.isSafeInteger(capacidade)&&capacidade>=1&&capacidade<=50,'Capacidade deve ficar entre 1 e 50 lugares.');
  return {numero,nome:clean(raw.nome,60),capacidade,ativa:raw.ativa!==false};
}
const kitchenTransitions={novo:['preparando','pronto','cancelado'],preparando:['pronto','cancelado'],pronto:['entregue'],entregue:[],cancelado:[]};
const canKitchenTransition=(from,to)=>kitchenTransitions[from]?.includes(to)===true;
const paymentForms=['dinheiro','cartao_credito_presencial','cartao_debito_presencial','pix_presencial','vale_presencial','outro_presencial'];
function billTotals(itens=[],taxaServicoPercentual=0,aplicarTaxa=true){
  const subtotalCentavos=(itens||[]).filter(i=>i.status!=='cancelado').reduce((n,i)=>n+(Number(i.subtotalCentavos)||0),0);
  const pct=aplicarTaxa?Math.min(30,Math.max(0,Number(taxaServicoPercentual)||0)):0;
  const taxaServicoCentavos=Math.round(subtotalCentavos*pct/100);
  return {subtotalCentavos,taxaServicoPercentual:pct,taxaServicoCentavos,totalCentavos:subtotalCentavos+taxaServicoCentavos};
}
function closeData(raw={},config={}){
  const formaPagamentoPresencial=String(raw.formaPagamentoPresencial||'');
  check(paymentForms.includes(formaPagamentoPresencial),'Informe como a conta foi paga no salão (registro presencial, sem cobrança pela plataforma).');
  const aplicarTaxaServico=raw.aplicarTaxaServico==null?config.taxaServicoPadrao!==false:raw.aplicarTaxaServico===true;
  const pessoas=raw.pessoas==null||raw.pessoas===''?null:Number(raw.pessoas);
  check(pessoas==null||(Number.isSafeInteger(pessoas)&&pessoas>=1&&pessoas<=100),'Número de pessoas inválido.');
  return {formaPagamentoPresencial,aplicarTaxaServico,pessoas,observacao:clean(raw.observacao,300)};
}
// Painel gerencial a partir das comandas carregadas (janela rotulada na tela).
function tableInsights(comandas=[],mesas=[],ms=Date.now()){
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(ms));
  const dayOf=c=>c.fechadoEm?.toDate?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(c.fechadoEm.toDate()):'';
  const fechadas=(comandas||[]).filter(c=>c.status==='fechada');
  const hoje=fechadas.filter(c=>dayOf(c)===day);
  const abertas=(comandas||[]).filter(c=>['aberta','conta'].includes(c.status));
  const vendasHojeCentavos=hoje.reduce((n,c)=>n+(c.totalCentavos||0),0);
  const porGarcom=new Map();
  for(const c of fechadas){
    const nome=c.garcomNome||'Loja';
    const row=porGarcom.get(nome)||{nome,comandas:0,totalCentavos:0};
    row.comandas++;row.totalCentavos+=c.totalCentavos||0;porGarcom.set(nome,row);
  }
  const ativas=(mesas||[]).filter(m=>m.ativa!==false);
  const ocupadas=ativas.filter(m=>['ocupada','conta'].includes(m.status)).length;
  return {
    mesasAtivas:ativas.length,mesasOcupadas:ocupadas,mesasLivres:Math.max(0,ativas.length-ocupadas),
    ocupacaoPercentual:ativas.length?Math.round(ocupadas/ativas.length*100):0,
    comandasAbertas:abertas.length,valorAbertoCentavos:abertas.reduce((n,c)=>n+(c.totalCentavos||0),0),
    fechadasHoje:hoje.length,vendasHojeCentavos,
    ticketMedioHojeCentavos:hoje.length?Math.round(vendasHojeCentavos/hoje.length):0,
    rankingGarcons:[...porGarcom.values()].sort((a,b)=>b.totalCentavos-a.totalCentavos).slice(0,10),
  };
}
module.exports={TABLES_PLAN_PRICE_CENTS,tablesPlanState,tablesPlanInput,tableConfig,tableData,canKitchenTransition,paymentForms,billTotals,closeData,tableInsights};
