export const onlinePaymentMethods=['pix_online','debito_online','cartao_online'];
export const isOnlinePayment=m=>onlinePaymentMethods.includes(m);
export const paymentLabels={pix:'Pix direto ao restaurante (sem QR da plataforma)',dinheiro:'Dinheiro na entrega/retirada',credito:'Cartão de crédito na entrega',debito:'Cartão de débito na entrega',vale_refeicao:'Vale-refeição',vale_alimentacao:'Vale-alimentação',pix_online:'Pix online Mercado Pago (QR Code)',debito_online:'Débito online Mercado Pago',cartao_online:'Crédito online Mercado Pago'};
export const weekdays=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
export const planActive=(plan,ms=Date.now())=>plan?.ativo===true&&plan.venceEm?.toMillis?.()>ms;
export const planLabel=(p,ms=Date.now())=>planActive(p,ms)?'Ativo':p?.ativo===true?'Vencido':p?'Suspenso':'Não contratado';
export const planDate=v=>v?.toDate?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(v.toDate()):'—';
export const slugify=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,64).replace(/-+$/,'');
export const emptyAddress=()=>({rotulo:'',logradouro:'',numero:'',bairro:'',cidade:'',uf:'SP',cep:'',complemento:''});
export const formatAddress=a=>[a.logradouro&&a.logradouro+', '+a.numero,a.bairro,a.complemento,[a.cidade,a.uf].filter(Boolean).join('/'),a.cep].filter(Boolean).join(' · ');
export function localNow(time=Date.now()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'short'}).formatToParts(new Date(time));
  const obj=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return {date:obj.year+'-'+obj.month+'-'+obj.day,time:obj.hour+':'+obj.minute,day:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(obj.weekday)};
}
export function promotionActive(p,ms=Date.now()){
  const n=localNow(ms);
  return p.ativo!==false&&(!p.inicio||n.date>=p.inicio)&&(!p.fim||n.date<=p.fim)&&(!p.dias?.length||p.dias.includes(n.day))&&(!p.horaInicio||n.time>=p.horaInicio)&&(!p.horaFim||n.time<p.horaFim);
}
export function promotionFor(promos,type,id,ms){
  return promos.filter(p=>p.tipo===type&&p.alvoId===id&&promotionActive(p,ms)).sort((a,b)=>a.precoCentavos-b.precoCentavos)[0]||null;
}
export function promotionTerms(p){
  const date=v=>v?.split('-').reverse().join('/');
  return [p.inicio&&'A partir de '+date(p.inicio),p.fim&&'Até '+date(p.fim),p.dias?.length&&p.dias.map(x=>weekdays[x]).join(', '),p.horaInicio&&p.horaInicio+'–'+p.horaFim,p.descricao].filter(Boolean).join(' · ');
}
