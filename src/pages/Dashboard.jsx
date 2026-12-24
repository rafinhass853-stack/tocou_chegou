import React,{useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {brl,call,date,statusLabel,useAction,useRecords,useDoc} from '../services';
import {Page,Metric,State,Notice,Empty,Button,Field,More} from '../components/UI';
import {MapPanel} from '../components/Maps';
function useClock(){const [t,set]=useState(Date.now());useEffect(()=>{const timer=setInterval(()=>set(Date.now()),15000);return()=>clearInterval(timer)},[]);return t}
const isFresh=(p,now)=>p.online===true&&p.atualizadoEm?.toMillis?.()>now-120000;
export function Dashboard({access}){
  if(access.papel==='estabelecimento')return <StoreDashboard access={access}/>;
  return <AdminDashboard/>;
}
function AdminDashboard(){
  const e=useRecords('estabelecimentos','','','',100),m=useRecords('motoboys','','','',100),r=useRecords('entregas'),p=useRecords('presencas','','','atualizadoEm',100),now=useClock();
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}),today=fmt.format(new Date(now)),fresh=p.items.filter(x=>isFresh(x,now)),todayRows=r.items.filter(x=>x.criadoEm?.toDate&&fmt.format(x.criadoEm.toDate())===today);
  return <Page title="Visão geral" subtitle="Acompanhe os indicadores da operação." action={<Link className="btn" to="/admin/estabelecimentos/novo">+ Novo estabelecimento</Link>}>
    <div className="metrics"><Metric label="Estabelecimentos ativos" value={e.loading||e.error?'—':e.items.filter(x=>x.ativo!==false).length} detail="Primeiros 100 cadastros"/><Metric label="Motoboys disponíveis" value={p.loading||p.error?'—':fresh.length} detail="Presença recente, até 100"/><Metric label="Entregas de hoje" value={r.loading||r.error?'—':todayRows.length} detail="Entre as 100 últimas"/><Metric label="Cotações pendentes" value={r.loading||r.error?'—':r.items.filter(x=>x.status==='cotacao_pendente').length} detail="Entre as 100 últimas"/></div>
    {[e,m,r,p].some(x=>x.error)&&<Notice message={{error:true,text:'Uma ou mais consultas falharam. Os indicadores afetados não são exibidos.'}}/>}
    <div className="dashboard-grid"><section className="panel"><div className="toolbar"><h2>Entregas recentes</h2><Link to="/admin/entregas">Ver todas</Link></div><State state={r}>{r.items.slice(0,8).map(x=><div className="activity" key={x.id}><div><strong>{x.estabelecimentoNome}</strong><small>{date(x.criadoEm)} · #{x.id.slice(-8)}</small></div><span className={'status '+(x.status==='entregue'?'green':'amber')}>{statusLabel[x.status]}</span></div>)}{!r.items.length&&<Empty/>}</State></section>
    <section className="panel"><div className="toolbar"><h2>Cadastros pendentes</h2></div><div className="activity"><span>Estabelecimentos sem acesso vinculado</span><strong>{e.loading||e.error?'—':e.items.filter(x=>!x.authUid).length}</strong></div><div className="activity"><span>Motoboys sem acesso vinculado</span><strong>{m.loading||m.error?'—':m.items.filter(x=>!x.authUid).length}</strong></div><p className="muted">Revise os cadastros antigos e emita convites individuais.</p><Link className="btn secondary" to="/admin/motoboys">Gerenciar motoboys</Link></section></div>
  </Page>
}
function StoreDashboard({access}){
  const s=useDoc('estabelecimentos',access.entidadeId),r=useRecords('entregas','estabelecimentoId',access.entidadeId);
  return <Page title={s.item?.nome||'Minha operação'} subtitle="Solicite e acompanhe suas entregas." action={<Link className="btn" to="/loja/nova-entrega">+ Nova entrega</Link>}>
    <State state={s}><div className="metrics"><Metric label="Saldo disponível" value={s.item?.financeiroRevisado?brl(s.item.saldoCentavos):'Em conciliação'}/><Metric label="Entregas em andamento" value={r.loading||r.error?'—':r.items.filter(x=>!['entregue','cancelada'].includes(x.status)).length} detail="Até 100 últimas solicitações"/><Metric label="Concluídas" value={r.loading||r.error?'—':r.items.filter(x=>x.status==='entregue').length} detail="Até 100 últimas solicitações"/></div></State>
    <section className="panel"><h2>Minhas entregas recentes</h2><State state={r}>{r.items.length?r.items.slice(0,6).map(x=><div className="activity" key={x.id}><strong>#{x.id.slice(-8)}</strong><span className="status amber">{statusLabel[x.status]}</span><span>{date(x.criadoEm)}</span></div>):<Empty/>}</State><Link to="/loja/entregas">Abrir entregas</Link></section>
  </Page>
}
export function Monitoring(){
  const e=useRecords('estabelecimentos','','','',300),p=useRecords('presencas','','','atualizadoEm',300),now=useClock(),fresh=p.items.filter(x=>isFresh(x,now));
  return <Page title="Mapa operacional" subtitle="Cercas dos estabelecimentos e presença compartilhada durante a disponibilidade."><div className="metrics"><Metric label="Disponíveis" value={p.loading||p.error?'—':fresh.length}/><Metric label="Com posição compartilhada" value={p.loading||p.error?'—':fresh.filter(x=>x.lat!=null).length}/><Metric label="Cercas cadastradas" value={e.loading||e.error?'—':e.items.filter(x=>x.cerca).length}/></div>
    <section className="panel"><MapPanel establishments={e.items.filter(x=>x.ativo!==false)} presence={fresh}/><p className="muted">Verde: posição aproximada, consentida e recente. Amarelo: área cadastrada. Posições expiram da visualização após 2 minutos; até 300 registros por consulta.</p></section>
    <section className="panel"><h2>Disponibilidade recente</h2><State state={p}>{fresh.length?fresh.map(x=><div className="activity" key={x.id}><strong>{x.nome}</strong><span className="status green">Disponível</span><small>{x.lat!=null?'Posição compartilhada':'Sem localização compartilhada'} · {date(x.atualizadoEm)}</small></div>):<Empty>Nenhum motoboy disponível no momento.</Empty>}</State></section>
  </Page>
}
const types={credito:'Crédito registrado',debito_reserva:'Reserva de entrega',estorno:'Estorno',taxa_plataforma:'Taxa da plataforma',repasse_a_pagar:'Repasse a pagar',conciliacao:'Conciliação'};
export function Finance({access}){
  const admin=access.papel==='adm',[size,setSize]=useState(100),state=useRecords('lancamentos',admin?'':'estabelecimentoId',admin?'':access.entidadeId,'criadoEm',size);
  const sum=t=>state.items.filter(x=>x.tipo===t).reduce((s,x)=>s+Number(x.valorCentavos||0),0);
  return <Page title="Financeiro" subtitle="Livro-razão de lançamentos registrados pelo backend. Não realiza transferência bancária."><div className="metrics"><Metric label="Créditos" value={state.loading||state.error?'—':brl(sum('credito'))} detail="Nos registros carregados"/><Metric label="Reservas" value={state.loading||state.error?'—':brl(-sum('debito_reserva'))} detail="Nos registros carregados"/><Metric label={admin?'Taxas da plataforma':'Estornos'} value={state.loading||state.error?'—':brl(sum(admin?'taxa_plataforma':'estorno'))} detail="Nos registros carregados"/>{admin&&<Metric label="Repasses a pagar registrados" value={state.loading||state.error?'—':brl(sum('repasse_a_pagar'))} detail="Não representa pagamento realizado"/>}</div>
    <section className="panel"><State state={state}>{state.items.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Tipo</th><th>Identificador da entrega</th><th>Justificativa</th><th>Valor</th></tr></thead><tbody>{state.items.map(x=><tr key={x.id}><td>{date(x.criadoEm)}</td><td>{types[x.tipo]||x.tipo}</td><td>{x.entregaId?.slice(-8)||'—'}</td><td>{x.motivo||'—'}</td><td className={x.valorCentavos<0?'negative':''}>{brl(x.valorCentavos)}</td></tr>)}</tbody></table></div>:<Empty/>}</State><More count={state.items.length} size={size} setSize={setSize}/></section>
  </Page>
}
export function Rates(){
  const state=useDoc('config','tarifasV2');
  return <Page title="Configurações" subtitle="Parâmetros de tarifação. Afetam apenas novas cotações."><State state={state}><RatesForm key={state.item?.atualizadoEm?.toMillis?.()||'default'} initial={state.item}/></State></Page>
}
function RatesForm({initial}){
  const defaults={minimoCentavos:800,baseCentavos:500,porKmCentavos:200,paradaExtraCentavos:300,taxaBps:1000},[data,setData]=useState(Object.fromEntries(Object.keys(defaults).map(k=>[k,(initial?.[k]??defaults[k])/100]))),action=useAction();
  return <form className="panel form" onSubmit={e=>{e.preventDefault();action.run(()=>call('salvarTarifas',Object.fromEntries(Object.entries(data).map(([k,v])=>[k,Math.round(Number(v)*100)]))))}}><h2>Tarifas de entrega</h2><Notice message={action.message}/><div className="form-grid">{Object.entries({minimoCentavos:'Tarifa mínima (R$)',baseCentavos:'Tarifa base (R$)',porKmCentavos:'Valor por km (R$)',paradaExtraCentavos:'Parada adicional (R$)',taxaBps:'Comissão da plataforma (%)'}).map(([k,label])=><Field key={k} label={label} required><input type="number" min={k==='minimoCentavos'?0.01:0} max={k==='taxaBps'?100:10000} step=".01" required value={data[k]} onChange={e=>setData({...data,[k]:e.target.value})}/></Field>)}</div><Button disabled={action.busy}>Salvar tarifas</Button></form>;
}
export function StoreProfile({access}){const s=useDoc('estabelecimentos',access.entidadeId);return <Page title="Minha loja" subtitle="Dados vinculados ao seu acesso."><State state={s}><section className="panel"><h2>{s.item?.nome}</h2><p>{s.item?.endereco}</p><p>{s.item?.cidade}</p><p>Responsável: {s.item?.responsavel}</p><p>Contato: {s.item?.celular}</p><p>Alterações devem ser solicitadas à administração.</p></section></State></Page>}
