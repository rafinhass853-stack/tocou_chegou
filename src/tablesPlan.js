// Plano fixo da gestão de mesas: R$ 99,90/mês por loja (decisão do Rafael).
export const TABLES_PLAN_PRICE_CENTS=9990;
export const tablesPlanLabels={trial:'Trial ativo',ativo:'Ativo',vencido:'Vencido',inativo:'Não contratado'};
const ms=v=>v?.toMillis?v.toMillis():v?.toDate?v.toDate().getTime():Number.isFinite(Number(v))&&Number(v)>0?Number(v):Date.parse(v||'')||null;
export function tablesPlanState(raw={},nowMs=Date.now()){
  const vencimentoMs=ms(raw?.vencimentoEm);
  let status=['trial','ativo','inativo'].includes(raw?.status)?raw.status:'inativo';
  if(['trial','ativo'].includes(status)&&vencimentoMs!=null&&vencimentoMs<=nowMs)status='vencido';
  return {status,ativo:['trial','ativo'].includes(status),valorCentavos:TABLES_PLAN_PRICE_CENTS,vencimentoMs};
}
