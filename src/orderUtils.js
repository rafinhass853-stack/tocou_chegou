export const orderColumns=[
  {key:'novo',label:'Novos',limitMinutes:15},
  {key:'aceito',label:'Aceitos',limitMinutes:20},
  {key:'preparando',label:'Em preparo',limitMinutes:45},
  {key:'pronto',label:'Prontos',limitMinutes:20},
  {key:'saiu_para_entrega',label:'Em entrega',limitMinutes:60},
  {key:'entregue',label:'Concluídos'},
];

export function orderAgeMinutes(order,now=Date.now()){
  const created=order?.criadoEm?.toMillis?.()??(typeof order?.criadoEm==='number'?order.criadoEm:Date.parse(order?.criadoEm||''));
  return Number.isFinite(created)&&created>0?Math.max(0,Math.floor((now-created)/60000)):null;
}

export function isOrderLate(order,now=Date.now()){
  const column=orderColumns.find(x=>x.key===order?.status);
  const age=orderAgeMinutes(order,now);
  return Boolean(column?.limitMinutes&&age!=null&&age>column.limitMinutes);
}

export function orderStatusClass(status){
  if(status==='entregue')return 'green';
  if(['recusado','cancelado'].includes(status))return 'red';
  if(status==='novo'||status==='preparando')return 'amber';
  return '';
}
