// Fase 5 — indicadores derivados SOMENTE dos registros já carregados em cada
// painel. Nada aqui busca dado novo nem inventa número: quem exibe rotula a
// janela/amostra (ex.: "últimos 100 pedidos carregados").
const DAY=86400000;
export const ts=v=>{const n=v?.toMillis?.()??(typeof v==='number'?v:Date.parse(v||''));return Number.isFinite(n)&&n>0?n:null};
const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'});
export const dayKeySP=ms=>dayFmt.format(new Date(ms));
const encerradoSemVenda=s=>['cancelado','recusado'].includes(s);

export function summarizeOrders(orders=[],now=Date.now()){
  const rows=orders.filter(Boolean),hoje=dayKeySP(now);
  const validos=rows.filter(o=>!encerradoSemVenda(o.status));
  const encerrados=rows.length-validos.length;
  const noDia=o=>{const t=ts(o.criadoEm);return t&&dayKeySP(t)===hoje};
  const ultimos7=o=>{const t=ts(o.criadoEm);return t&&t>now-7*DAY&&t<=now+DAY};
  const itens=new Map(),lojas=new Map();
  for(const o of validos){
    for(const i of o.itens||[]){
      const nome=String(i.nome||'Item').trim()||'Item',qtd=Number(i.quantidade||1)||1;
      const cur=itens.get(nome)||{nome,quantidade:0,receitaCentavos:0};
      cur.quantidade+=qtd;cur.receitaCentavos+=Number(i.subtotalCentavos||0);itens.set(nome,cur);
    }
    const nome=String(o.estabelecimentoNome||'Loja').trim()||'Loja';
    const cur=lojas.get(nome)||{nome,pedidos:0,receitaCentavos:0};
    cur.pedidos++;cur.receitaCentavos+=Number(o.totalCentavos||0);lojas.set(nome,cur);
  }
  const entregues=rows.filter(o=>o.status==='entregue');
  return {
    total:rows.length,
    hoje:rows.filter(noDia).length,
    ultimos7:rows.filter(ultimos7).length,
    entregues:entregues.length,
    canceladosRecusados:encerrados,
    taxaCancelamentoPct:rows.length?Math.round(encerrados/rows.length*1000)/10:null,
    ticketMedioCentavos:validos.length?Math.round(validos.reduce((n,o)=>n+Number(o.totalCentavos||0),0)/validos.length):null,
    receitaEntreguesCentavos:entregues.reduce((n,o)=>n+Number(o.totalCentavos||0),0),
    topItens:[...itens.values()].sort((a,b)=>b.quantidade-a.quantidade||b.receitaCentavos-a.receitaCentavos).slice(0,5),
    topLojas:[...lojas.values()].sort((a,b)=>b.pedidos-a.pedidos||b.receitaCentavos-a.receitaCentavos).slice(0,5),
  };
}

// Motoboy vê só o líquido dele (repasseCentavos / repasses), nunca total/taxa.
export function summarizeCourier(deliveries=[],repasses=[],now=Date.now()){
  const hoje=dayKeySP(now),entregues=deliveries.filter(d=>d.status==='entregue');
  const noDia=d=>{const t=ts(d.criadoEm);return t&&dayKeySP(t)===hoje};
  const ultimos7=d=>{const t=ts(d.criadoEm);return t&&t>now-7*DAY&&t<=now+DAY};
  const liquido=list=>list.reduce((n,d)=>n+Number(d.repasseCentavos||0),0);
  const somaStatus=st=>repasses.filter(r=>st.includes(r.status)).reduce((n,r)=>n+Number(r.valorCentavos||0),0);
  return {
    entreguesHoje:entregues.filter(noDia).length,
    entregues7:entregues.filter(ultimos7).length,
    liquidoHojeCentavos:liquido(entregues.filter(noDia)),
    liquido7Centavos:liquido(entregues.filter(ultimos7)),
    repassePendenteCentavos:somaStatus(['pendente']),
    repasseEnviadoCentavos:somaStatus(['enviado']),
    repassePagoCentavos:somaStatus(['pago']),
  };
}

export function menuQuality(produtos=[]){
  const rows=produtos.filter(Boolean),ativos=rows.filter(p=>p.ativo!==false);
  return {
    total:rows.length,ativos:ativos.length,
    semFoto:ativos.filter(p=>!p.imagem).length,
    semPreco:ativos.filter(p=>!(Number(p.precoCentavos)>0)).length,
    esgotados:ativos.filter(p=>p.esgotado).length,
    categorias:new Set(rows.map(p=>String(p.categoria||'').trim()).filter(Boolean)).size,
  };
}

const esc=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
export const toCsv=(head,rows)=>[head.map(esc).join(';'),...rows.map(r=>r.map(esc).join(';'))].join('\n');
// CSV de pedidos sem dado pessoal (sem cliente, telefone ou endereço).
export const ordersCsv=(orders,fmtDate)=>toCsv(
  ['Data','Pedido','Loja','Status','Pagamento','Total (centavos)'],
  orders.map(o=>[fmtDate(o.criadoEm),String(o.id||'').slice(-8),o.estabelecimentoNome||'',o.status||'',o.pagamentoOnline?.status||o.formaPagamento||'',Number(o.totalCentavos||0)]));
// CSV do motoboy: só o líquido dele por entrega concluída/cancelada.
export const courierCsv=(deliveries,fmtDate)=>toCsv(
  ['Data','Loja','Status','Voce recebe - liquido (centavos)'],
  deliveries.filter(d=>['entregue','cancelada'].includes(d.status)).map(d=>[fmtDate(d.criadoEm),d.estabelecimentoNome||'',d.status||'',d.repasseCentavos??'']));
export function downloadCsv(filename,csv){
  const blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
