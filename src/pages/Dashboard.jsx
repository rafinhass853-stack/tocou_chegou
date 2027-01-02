import React,{useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {brl,call,date,statusLabel,useAction,useRecords,useDoc} from '../services';
import {Page,Metric,State,Notice,Empty,Button,Field,More} from '../components/UI';
import {MapPanel,FenceEditor,AddressInput} from '../components/Maps';
import {maskDocument,maskPhone} from '../credentials';
import {summarizeStorePayments,storePaymentsCsv} from '../storeFinance';
import {reconcileFinance,reconciliationCategories} from '../reconciliation';
import {summarizeOrders,ordersCsv,downloadCsv} from '../panelInsights';
import {tablesPlanState,tablesPlanLabels} from '../tablesPlan';
function useClock(){const [t,set]=useState(Date.now());useEffect(()=>{const timer=setInterval(()=>set(Date.now()),15000);return()=>clearInterval(timer)},[]);return t}
const isFresh=(p,now)=>p.online===true&&p.atualizadoEm?.toMillis?.()>now-120000;
export function Dashboard({access}){
  if(access.papel==='estabelecimento')return <StoreDashboard access={access}/>;
  return <AdminDashboard/>;
}
function AuditPanel(){
  const action=useAction(),[rows,setRows]=useState(null),[mfa,setMfa]=useState(null);
  const load=()=>action.run(async()=>{const [a,m]=await Promise.all([call('listarAuditoria',{limite:100}),call('statusMfaAdm',{})]);setRows(a.registros||[]);setMfa(m);return {mensagem:'Auditoria atualizada.'}});
  return <section className="panel"><div className="toolbar"><div><h2>Auditoria e segurança ADM</h2><small>Últimas ações registradas pelo servidor. MFA/TOTP depende de Identity Platform e cadastro dos dois ADMs; imposição ainda não ativa para não bloquear acesso.</small></div><Button secondary disabled={action.busy} onClick={load}>{action.busy?'Carregando…':'Carregar auditoria'}</Button></div><Notice message={action.message}/>{mfa&&<p className={'status '+(mfa.mfaCadastrado?'green':'amber')}>{mfa.mfaCadastrado?'MFA cadastrado neste ADM ('+mfa.quantidadeFatores+' fator(es)).':'MFA ainda não cadastrado neste ADM.'}</p>}{rows&&(rows.length?<div className="table-wrap"><table><thead><tr><th>Quando</th><th>Ação</th><th>Alvo</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.criadoEm?date({toDate:()=>new Date(r.criadoEm)}):'—'}</td><td>{r.acao}</td><td>{String(r.alvo||'').slice(-12)}</td></tr>)}</tbody></table></div>:<Empty>Nenhum registro de auditoria.</Empty>)}</section>;
}
function AdminDashboard(){
  const e=useRecords('estabelecimentos','','','',100),m=useRecords('motoboys','','','',100),r=useRecords('entregas','','','criadoEm',50),p=useRecords('presencas','online',true,'atualizadoEm',100),ped=useRecords('pedidos','','','criadoEm',100),now=useClock();const incidentes=[...ped.items.filter(x=>x.status==='novo'&&now-(x.criadoEm?.toMillis?.()||now)>15*60000).map(x=>({id:'p'+x.id,texto:'Pedido novo parado há +15 min · '+(x.estabelecimentoNome||'')+' #'+x.id.slice(-8)})),...r.items.filter(x=>x.status==='aguardando_motoboy'&&now-(x.criadoEm?.toMillis?.()||now)>10*60000).map(x=>({id:'e'+x.id,texto:'Entrega sem motoboy há +10 min · '+(x.estabelecimentoNome||'')})),...e.items.filter(x=>x.pausadaCobranca).map(x=>({id:'l'+x.id,texto:'Loja pausada por cobrança · '+x.nome}))];const pedidosHoje=ped.items.filter(x=>x.criadoEm?.toDate&&fmt0(x)===new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date(now)));function fmt0(x){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(x.criadoEm.toDate())}
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}),today=fmt.format(new Date(now)),fresh=p.items.filter(x=>isFresh(x,now)),todayRows=r.items.filter(x=>x.criadoEm?.toDate&&fmt.format(x.criadoEm.toDate())===today);
  return <Page title="Visão geral" subtitle="Acompanhe os indicadores da operação." action={<Link className="btn" to="/admin/estabelecimentos/novo">+ Novo estabelecimento</Link>}>
    <div className="metrics"><Metric label="Lojas ativas em produção" value={e.loading||e.error?'—':e.items.filter(x=>x.producaoAtiva===true).length} detail="Na vitrine e aceitando pedidos"/><Metric label="Motoboys disponíveis" value={p.loading||p.error?'—':fresh.length} detail="Presença recente, até 100"/><Metric label="Entregas de hoje" value={r.loading||r.error?'—':todayRows.length} detail="Entre as 50 últimas"/><Metric label="Pedidos de hoje" value={ped.loading||ped.error?'—':pedidosHoje.length} detail={"Ticket médio "+(pedidosHoje.length?brl(Math.round(pedidosHoje.reduce((n,x)=>n+(x.totalCentavos||0),0)/pedidosHoje.length)) :'—')}/><Metric label="Incidentes" value={incidentes.length} detail="Fila operacional abaixo"/><Metric label="Cotações pendentes" value={r.loading||r.error?'—':r.items.filter(x=>x.status==='cotacao_pendente').length} detail="Entre as 50 últimas"/></div>
    {[e,m,r,p,ped].some(x=>x.error)&&<Notice message={{error:true,text:'Uma ou mais consultas falharam. Os indicadores afetados não são exibidos.'}}/>}
    {(()=>{const ins=summarizeOrders(ped.items,now);return <section className="panel" aria-label="Resumo executivo"><div className="toolbar"><div><h2>Resumo executivo</h2><small>Janela carregada: últimos 100 pedidos e até 100 lojas — não é o total histórico.</small></div><Button secondary disabled={!ped.items.length} onClick={()=>downloadCsv('pedidos-janela.csv',ordersCsv(ped.items,v=>date(v)))}>Exportar pedidos (CSV)</Button></div><div className="metrics"><Metric label="Pedidos em 7 dias" value={ped.loading||ped.error?'—':ins.ultimos7} detail="Na janela carregada"/><Metric label="Ticket médio" value={ins.ticketMedioCentavos==null?'—':brl(ins.ticketMedioCentavos)} detail="Sem cancelados/recusados da janela"/><Metric label="Cancelados/recusados" value={ins.taxaCancelamentoPct==null?'—':ins.taxaCancelamentoPct+'%'} detail={ins.canceladosRecusados+' de '+ins.total+' na janela'}/><Metric label="Lojas ativas / carregadas" value={e.loading||e.error?'—':e.items.filter(x=>x.producaoAtiva===true).length+' / '+e.items.length} detail="Até 100 lojas carregadas"/></div>{ins.topLojas.length>0&&<><h3>Lojas com mais pedidos na janela</h3><ol>{ins.topLojas.map(l=><li key={l.nome}><strong>{l.nome}</strong> · {l.pedidos} pedido(s) · {brl(l.receitaCentavos)}</li>)}</ol></>}</section>})()}
    <section className="panel"><h2>Fila de incidentes</h2>{incidentes.length?incidentes.slice(0,20).map(x=><div className="activity" key={x.id}><span>{x.texto}</span><span className="status red">Atenção</span></div>):<Empty>Nenhum incidente agora.</Empty>}</section><div className="dashboard-grid"><section className="panel"><div className="toolbar"><h2>Entregas recentes</h2><Link to="/admin/entregas">Ver todas</Link></div><State state={r}>{r.items.slice(0,8).map(x=><div className="activity" key={x.id}><div><strong>{x.estabelecimentoNome}</strong><small>{date(x.criadoEm)} · #{x.id.slice(-8)}</small></div><span className={'status '+(x.status==='entregue'?'green':'amber')}>{statusLabel[x.status]}</span></div>)}{!r.items.length&&<Empty/>}</State></section>
    <section className="panel"><div className="toolbar"><h2>Cadastros pendentes</h2></div><div className="activity"><span>Estabelecimentos sem acesso vinculado</span><strong>{e.loading||e.error?'—':e.items.filter(x=>!x.authUid).length}</strong></div><div className="activity"><span>Motoboys sem acesso vinculado</span><strong>{m.loading||m.error?'—':m.items.filter(x=>!x.authUid).length}</strong></div><p className="muted">Revise os cadastros antigos e emita convites individuais.</p><Link className="btn secondary" to="/admin/motoboys">Gerenciar motoboys</Link></section></div>
    <AuditPanel/><section className="panel quick-actions"><div><h2>Ações rápidas</h2><p className="muted">Acesse diretamente as tarefas mais frequentes da operação.</p></div><div className="quick-action-grid"><Link className="quick-action" to="/admin/estabelecimentos/novo"><strong>Novo estabelecimento</strong><small>Cadastre uma loja e configure o acesso.</small></Link><Link className="quick-action" to="/admin/motoboys/novo"><strong>Novo motoboy</strong><small>Valide documentação e habilite o entregador.</small></Link><Link className="quick-action" to="/admin/entregas"><strong>Revisar cotações</strong><small>Confira solicitações que aguardam distância.</small></Link><Link className="quick-action" to="/admin/financeiro"><strong>Livro financeiro</strong><small>Consulte Mercado Pago, cobranças e repasses.</small></Link></div></section>
  </Page>
}
function StoreDashboard({access}){const base=access.admViewing?'/admin/estabelecimentos/'+access.entidadeId+'/tela':'/loja';
  const s=useDoc('estabelecimentos',access.entidadeId),r=useRecords('entregas','estabelecimentoId',access.entidadeId),pedLoja=useRecords('pedidos','estabelecimentoId',access.entidadeId,'criadoEm',100);const insLoja=summarizeOrders(pedLoja.items);
  return <Page title={s.item?.nome||'Minha operação'} subtitle="Solicite e acompanhe suas entregas." action={<Link className="btn" to={base+'/nova-entrega'}>+ Nova entrega</Link>}>
    <State state={s}><div className="metrics"><Metric label="Gestão de mesas" value={tablesPlanLabels[tablesPlanState(s.item?.planoMesas||{}).status]} detail={(()=>{const plano=tablesPlanState(s.item?.planoMesas||{});return brl(9990)+'/mês fixo'+(plano.vencimentoMs?' · '+(plano.ativo?'vence ':'venceu ')+date({toDate:()=>new Date(plano.vencimentoMs)}):'')})()}/><Metric label="Mercado Pago da loja" value={s.item?.mpConectado?'Conectado':'Não conectado'} detail="Sem saldo prévio para chamar motoboy"/><Metric label="Entregas em andamento" value={r.loading||r.error?'—':r.items.filter(x=>!['entregue','cancelada'].includes(x.status)).length} detail="Até 100 últimas solicitações"/><Metric label="Concluídas" value={r.loading||r.error?'—':r.items.filter(x=>x.status==='entregue').length} detail="Até 100 últimas solicitações"/><Metric label="Pedidos de hoje" value={pedLoja.loading||pedLoja.error?'—':insLoja.hoje} detail="Entre os 100 últimos pedidos"/><Metric label="Ticket médio" value={insLoja.ticketMedioCentavos==null?'—':brl(insLoja.ticketMedioCentavos)} detail="Sem cancelados/recusados da janela"/><Metric label="Cancelados/recusados" value={pedLoja.loading||pedLoja.error?'—':insLoja.canceladosRecusados} detail="Entre os 100 últimos pedidos"/></div>{pedLoja.error&&<Notice message={{error:true,text:'Não foi possível carregar os pedidos da loja agora.'}}/>}</State>
    <section className="panel quick-actions"><div><h2>O que você deseja fazer?</h2><p className="muted">Organize o cardápio, acompanhe clientes e chame motoboys quando precisar.</p></div><div className="quick-action-grid"><Link className="quick-action primary" to={base+'/nova-entrega'}><strong>Chamar motoboy</strong><small>Informe destinos, volumes e solicite uma cotação.</small></Link><Link className="quick-action" to={base+'/entregas'}><strong>Acompanhar entregas</strong><small>Veja cotações, reservas, status e comprovantes.</small></Link><Link className="quick-action" to={base+'/cardapio'}><strong>Gerenciar cardápio</strong><small>Atualize produtos, combos, promoções e link público.</small></Link><Link className="quick-action" to={base+'/clientes'}><strong>Gerenciar clientes</strong><small>Consulte cadastros autorizados e endereços.</small></Link></div></section>
    <MercadoPagoLoja access={access}/><section className="panel"><h2>Minhas entregas recentes</h2><State state={r}>{r.items.length?r.items.slice(0,6).map(x=><div className="activity" key={x.id}><strong>#{x.id.slice(-8)}</strong><span className="status amber">{statusLabel[x.status]}</span><span>{date(x.criadoEm)}</span></div>):<Empty/>}</State><Link to={base+'/entregas'}>Abrir entregas</Link></section>
  </Page>
}
function useMapaOperacional(storeId){
  const [data,setData]=useState(null),[error,setError]=useState('');
  useEffect(()=>{let alive=true;const load=()=>call('mapaOperacional',storeId?{estabelecimentoId:storeId}:{}).then(r=>{if(alive){setData(r);setError('')}}).catch(e=>alive&&setError(e.message||'Falha ao carregar o mapa.'));
    load();const t=setInterval(()=>{if(!document.hidden)load()},60000);return()=>{alive=false;clearInterval(t)}},[storeId]);
  return {data,error};
}
export function Monitoring(){
  const {data,error}=useMapaOperacional(null);
  const lojas=(data?.lojas||[]).filter(x=>x.ativo!==false),motos=data?.motoboys||[];
  return <Page title="Mapa operacional" subtitle="Todas as lojas e motoboys online agora. Atualiza a cada 60 segundos."><div className="metrics"><Metric label="Motoboys online" value={data?motos.length:'—'} detail="Presença fresca (até 2 min)"/><Metric label="Com posição compartilhada" value={data?motos.filter(x=>x.lat!=null).length:'—'}/><Metric label="Lojas no mapa" value={data?lojas.filter(x=>x.cerca).length:'—'} detail={'de '+lojas.length+' estabelecimentos'}/></div>
    {error&&<Notice message={{error:true,text:error}}/>}
    <section className="panel"><MapPanel establishments={lojas} presence={motos}/><p className="muted">Ícone de loja = estabelecimento. Ícone de moto = motoboy online, posição aproximada e recente; some após 2 minutos sem sinal.</p></section>
    <section className="panel"><h2>Motoboys online</h2>{motos.length?motos.map((x,i)=><div className="activity" key={i}><strong>{x.nome}{x.proprio?' · próprio'+(x.estabelecimentoNome?' de '+x.estabelecimentoNome:''):''}</strong><span className="status green">Online</span><small>{x.lat!=null?'Posição compartilhada':'Sem localização compartilhada'}</small></div>):<Empty>Nenhum motoboy online no momento.</Empty>}</section>
  </Page>
}
export function StoreMap({access}){
  const {data,error}=useMapaOperacional(access.admViewing?access.entidadeId:null);
  const lojas=data?.lojas||[],motos=data?.motoboys||[];
  return <Page title="Mapa operacional" subtitle="Sua loja e os motoboys online disponíveis. Você monitora só as suas entregas; de outras lojas, nada aparece.">
    <div className="metrics"><Metric label="Motoboys online" value={data?motos.length:'—'} detail="Plataforma + próprios da sua loja"/><Metric label="Com posição no mapa" value={data?motos.filter(x=>x.lat!=null).length:'—'}/><Metric label="Próprios online" value={data?motos.filter(x=>x.proprio).length:'—'}/></div>
    {error&&<Notice message={{error:true,text:error}}/>}
    <section className="panel"><MapPanel establishments={lojas} presence={motos}/><p className="muted">Ícone de loja = o seu estabelecimento. Ícone de moto = motoboy online (posição aproximada, atualiza a cada 60 segundos). Detalhe, rota e cliente só das suas entregas, em Pedidos/Minhas entregas.</p></section>
    <section className="panel"><h2>Disponíveis agora</h2>{motos.length?motos.map((x,i)=><div className="activity" key={i}><strong>{x.nome}{x.proprio?' · seu motoboy próprio':''}</strong><span className="status green">Online</span><small>{x.lat!=null?'Posição compartilhada':'Sem localização compartilhada'}</small></div>):<Empty>Nenhum motoboy online no momento. Ao chamar, a oferta vai para quem ficar online.</Empty>}</section>
  </Page>
}
const types={repasse_autorizado_mp:'Repasse autorizado (MP da loja)',credito:'Crédito registrado',credito_recarga_mp:'Recarga Mercado Pago',debito_reserva:'Reserva de entrega',estorno:'Estorno',taxa_plataforma:'Taxa da plataforma',repasse_a_pagar:'Repasse a pagar',conciliacao:'Conciliação'};
export function Billing({access}){
  const admin=access.papel==='adm',action=useAction(),[periodo,setPeriodo]=useState(new Date().toISOString().slice(0,7));
  const charges=useRecords('cobrancasPlataforma',admin?'':'estabelecimentoId',admin?'':access.entidadeId,'criadoEm',200);
  const closings=useRecords('fechamentosPlataforma',admin?'':'estabelecimentoId',admin?'':access.entidadeId,'criadoEm',100);
  const open=charges.items.filter(x=>x.status==='aberta'),openTotal=open.reduce((n,x)=>n+Number(x.totalCentavos||0),0);
  const stores=[...new Map(open.map(x=>[x.estabelecimentoId,x])).values()];
  return <section className="panel"><h2>Cobrança da plataforma</h2><p className="muted">R$ 2,99 por pedido + R$ 1 fixo por entrega (plataforma ou própria) e gestão de mesas R$ 99,90/mês fixo quando ativada pelo ADM. Repasse do motoboy sai da conta MP da loja, sem duplicar a taxa. Extrato por loja, fechamento mensal e baixa manual (Pix direto ao Rafael).</p><Notice message={action.message}/>
  <div className="metrics"><Metric label="Em aberto (carregado)" value={brl(openTotal)}/><Metric label="Lançamentos abertos" value={open.length}/><Metric label="Fechamentos aguardando" value={closings.items.filter(x=>x.status==='aguardando_pagamento').length}/></div>
  {admin&&<div className="toolbar"><label>Período <input type="month" value={periodo} onChange={e=>setPeriodo(e.target.value)}/></label><Button secondary disabled={action.busy} onClick={()=>action.run(()=>call('verificarAtrasos',{}),'Lojas vencidas pausadas.')}>Pausar lojas vencidas</Button></div>}
  {admin&&stores.map(x=><div className="toolbar" key={x.estabelecimentoId}><span>{x.estabelecimentoNome||x.estabelecimentoId.slice(-8)} · {open.filter(y=>y.estabelecimentoId===x.estabelecimentoId).length} lançamentos · {brl(open.filter(y=>y.estabelecimentoId===x.estabelecimentoId).reduce((n,y)=>n+y.totalCentavos,0))}</span><Button disabled={action.busy} onClick={()=>action.run(()=>call('fecharCobrancas',{estabelecimentoId:x.estabelecimentoId,periodo}),'Fechamento gerado.')}>Fechar período</Button></div>)}
  <h3>Fechamentos</h3>{closings.items.length?closings.items.map(f=><div className="toolbar" key={f.id}><span>{f.estabelecimentoNome||f.estabelecimentoId.slice(-8)} · {f.periodo} · {brl(f.totalCentavos)} · {f.status==='pago'?'Pago':'Aguardando pagamento'} · vence {date(f.vencimentoEm)}</span>{admin&&f.status!=='pago'&&<Button disabled={action.busy} onClick={()=>{if(window.confirm('Registrar baixa de '+brl(f.totalCentavos)+'?'))action.run(()=>call('registrarBaixaCobranca',{id:f.id,formaPagamento:'pix'}),'Baixa registrada.')}}>Registrar baixa</Button>}</div>):<Empty>Nenhum fechamento.</Empty>}
  <h3>Extrato</h3>{charges.items.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Loja</th><th>Tipo</th><th>Taxa pedido</th><th>Taxa entrega fixa</th><th>Total</th><th>Status</th></tr></thead><tbody>{charges.items.map(x=><tr key={x.id}><td>{date(x.criadoEm)}</td><td>{x.estabelecimentoNome||String(x.estabelecimentoId||'').slice(-8)}</td><td>{x.tipo==='plano_mesas'?'Plano gestão de mesas':x.tipo}</td><td>{brl(x.taxaPedidoCentavos)}</td><td>{brl(x.taxaEntregaPlataformaCentavos)}</td><td>{brl(x.totalCentavos)}</td><td>{x.status}</td></tr>)}</tbody></table></div>:<Empty>Nenhuma cobrança ainda.</Empty>}
  </section>;
}

const payLabels={pix_online:'Pix online',debito_online:'Débito online',cartao_online:'Crédito online'};
const payStatus={pago:'Pago',pendente:'Pendente',criando:'Criando',erro:'Erro',expirado:'Expirado'};


const mpStatus={approved:'Aprovado',pending:'Pendente',in_process:'Em análise',authorized:'Autorizado',rejected:'Recusado',cancelled:'Cancelado',refunded:'Estornado',charged_back:'Chargeback',in_mediation:'Em mediação'};
export function MpContaPanel({estabelecimentoId,titulo}){
  const action=useAction();const [data,setData]=useState(null),[dias,setDias]=useState(30),[filtro,setFiltro]=useState('');
  const carregar=async d=>{const r=await action.run(()=>call('painelMercadoPago',{estabelecimentoId,dias:d}),'Atualizado direto da API do Mercado Pago.');if(r)setData(r)};
  useEffect(()=>{carregar(dias)},[estabelecimentoId]);
  const rows=(data?.rows||[]).filter(r=>!filtro||r.status===filtro),res=data?.resumo,max=Math.max(1,...(res?.porDia||[]).map(x=>x.liquidoCentavos));
  return <section className="panel mp-panel"><div className="mp-head"><div><h2>{titulo||'Mercado Pago — conta da loja'}</h2>
  <p className="muted">{data?.conta?<>Conta conectada: <strong>{[data.conta.nome,data.conta.nickname&&'@'+data.conta.nickname,data.conta.emailMascarado].filter(Boolean).join(' · ')}</strong> · ID {data.conta.userId}</>:'Identidade, pagamentos, liberações e estornos direto da API oficial, com o token da loja — sem expor token.'}</p></div>
  <div className="toolbar"><label>Período <select value={dias} onChange={e=>{setDias(Number(e.target.value));carregar(Number(e.target.value))}}><option value={7}>7 dias</option><option value={30}>30 dias</option><option value={90}>90 dias</option></select></label>
  <Button secondary disabled={action.busy} onClick={()=>carregar(dias)}>{action.busy?'Atualizando...':'Atualizar da API'}</Button></div></div>
  <Notice message={action.message}/>
  {data&&!data.valida&&<Empty>{data.mensagem}</Empty>}
  {data?.pagamentosErro&&<Notice message={{error:true,text:data.pagamentosErro}}/>}
  {res&&<><div className="metrics">
    <Metric label="Pedidos da plataforma no período" value={data.total||0} detail="Só pagamentos de pedidos reais do Tocou, Chegou desta loja — movimentação pessoal da conta MP não entra"/>
    <Metric label="Líquido aprovado no período" value={brl(res.liquidoCentavos)} detail={res.aprovadosQtd+' pagamentos aprovados'}/>
    <Metric label="Já liberado (money release)" value={brl(res.liberadoCentavos)}/>
    <Metric label="A liberar" value={brl(res.aLiberarCentavos)} detail={res.proximaLiberacao?'Próxima liberação '+new Date(res.proximaLiberacao).toLocaleDateString('pt-BR'):'Sem liberação pendente'}/>
    <Metric label="Taxas Mercado Pago" value={brl(res.taxasCentavos)} detail={'Bruto '+brl(res.brutoCentavos)}/>
    <Metric label="Estornos / chargebacks" value={res.estornadosQtd} detail={brl(res.estornadoCentavos)+' líquido afetado'}/>
    <Metric label="Pendentes / em análise" value={res.pendentesQtd}/>
  </div>
  {res.porDia.length>0&&<div className="mp-chart" aria-label="Líquido aprovado por dia">{res.porDia.map(x=><div key={x.dia} className="mp-bar"><span style={{height:Math.max(6,Math.round(x.liquidoCentavos/max*100))+'%'}} title={x.dia+' · '+brl(x.liquidoCentavos)}/><small>{x.dia.slice(8,10)}/{x.dia.slice(5,7)}</small></div>)}</div>}
  <div className="toolbar"><label>Status <select value={filtro} onChange={e=>setFiltro(e.target.value)}><option value="">Todos</option>{Object.entries(mpStatus).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><span className="muted">{rows.length} de {data.total} pagamentos de pedidos da plataforma no período</span></div>
  {rows.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Pagamento MP</th><th>Método</th><th>Total</th><th>Líquido loja</th><th>Taxas</th><th>Liberação</th><th>Status</th></tr></thead><tbody>
  {rows.map(r=><tr key={r.id}><td>{r.aprovadoEm||r.criadoEm?new Date(r.aprovadoEm||r.criadoEm).toLocaleString('pt-BR'):'—'}</td><td>#{String(r.id).slice(-10)}{r.referencia&&<><br/><small>ref. {String(r.referencia).slice(-12)}</small></>}</td><td>{r.metodo||r.tipo}{r.parcelas>1?' · '+r.parcelas+'x':''}</td><td>{brl(r.totalCentavos)}</td><td><strong>{brl(r.liquidoCentavos)}</strong></td><td>{brl(r.taxasCentavos)}</td><td>{r.liberacaoEm?new Date(r.liberacaoEm).toLocaleDateString('pt-BR'):'—'}</td><td><span className={'status '+(r.status==='approved'?'green':['refunded','charged_back','rejected','cancelled'].includes(r.status)?'red':'amber')}>{mpStatus[r.status]||r.status}</span>{r.statusDetalhe&&<><br/><small>{r.statusDetalhe}</small></>}</td></tr>)}
  </tbody></table></div>:<Empty>Nenhum pedido pago online neste período — valores zerados. Movimentação pessoal da conta Mercado Pago não aparece aqui; só pedido real da plataforma.</Empty>}
  <p className="muted">Relatórios de conciliação (dinheiro liberado / dinheiro em conta) e logs detalhados ficam em Suas integrações no painel do Mercado Pago; aqui mostramos o que a API entrega em tempo real para esta conta.</p></>}
  </section>;
}

export function MercadoPagoGestao(){
  const stores=useRecords('estabelecimentos','','','',300),hooks=useRecords('webhookEventos','','','criadoEm',50),pays=useRecords('pagamentosOnline','','','criadoEm',200),gw=useDoc('config','pagamentoOnline'),action=useAction();
  const [results,setResults]=useState({}),[aberta,setAberta]=useState('');
  const conectadas=stores.items.filter(x=>x.mpConectado===true);
  const ultimoHook=hooks.items.find(h=>h.gateway==='mercadopago');
  const erros=pays.items.filter(x=>x.status==='erro').length+hooks.items.filter(h=>h.resultado&&!['confirmado','vinculado'].includes(h.resultado)).length;
  const ultimoUso=id=>{const rows=[...pays.items.filter(x=>x.estabelecimentoId===id).map(x=>x.criadoEm),...hooks.items.filter(h=>h.estabelecimentoId===id).map(h=>h.criadoEm)].filter(Boolean).sort((a,b)=>(b.toMillis?.()||0)-(a.toMillis?.()||0));return rows[0]};
  const verificar=async loja=>{const r=await action.run(()=>call('verificarConexaoMercadoPago',{estabelecimentoId:loja.id}));setResults(prev=>({...prev,[loja.id]:r?.valida?{ok:true,texto:'OK agora: '+[r.conta.nome,r.conta.nickname&&'@'+r.conta.nickname,r.conta.emailMascarado].filter(Boolean).join(' · ')}:{ok:false,texto:r?.mensagem||'Falhou — veja o aviso acima.'}}))};
  return <section className="panel"><h2>Mercado Pago — gestão de conexões</h2>
  <p className="muted">Quem conectou, de quem é a conta e se a API responde agora. “Verificar agora” chama o Mercado Pago com o token guardado da loja — sem expor token. No painel do Mercado Pago (Suas integrações → aplicação Tocou Chegou) ficam logs, requisições à API, entrega/reenvio de webhooks e qualidade da integração.</p>
  <Notice message={action.message}/>
  <div className="metrics">
    <Metric label="Lojas conectadas" value={stores.loading?'—':conectadas.length} detail={'de '+stores.items.length+' estabelecimentos'}/>
    <Metric label="Pagamento online" value={gw.item?.ativo?'Ligado':'Desligado'} detail='Somente Mercado Pago'/>
    <Metric label="Último webhook MP" value={ultimoHook?date(ultimoHook.criadoEm):'Nenhum ainda'} detail={ultimoHook?(ultimoHook.tipo+' · '+ultimoHook.resultado):'Aguardando primeiro evento'}/>
    <Metric label="Erros recentes" value={erros} detail="Pagamentos com erro + webhooks não confirmados (janela carregada)"/>
  </div>
  {conectadas.length?<div className="table-wrap"><table><thead><tr><th>Estabelecimento</th><th>Conta Mercado Pago</th><th>Conectado em</th><th>Último uso/webhook</th><th>Verificação</th><th>Ação</th></tr></thead><tbody>
  {conectadas.map(loja=>{const c=loja.mpConta||{},quem=[c.nome,c.nickname&&'@'+c.nickname,c.emailMascarado].filter(Boolean).join(' · '),uso=ultimoUso(loja.id),res=results[loja.id];return <tr key={loja.id}><td><strong>{loja.nome}</strong>{loja.producaoAtiva?'':' · inativa'}</td><td>{quem||'Sem identificação gravada'}{(c.userId||loja.mpUserId)&&<><br/><small>ID {c.userId||loja.mpUserId}</small></>}</td><td>{loja.mpConectadoEm?date(loja.mpConectadoEm):'—'}</td><td>{uso?date(uso):'Sem uso ainda'}</td><td>{res?<span className={'status '+(res.ok?'green':'red')}>{res.texto}</span>:loja.mpVerificadoEm?<span className="status green">Verificado {date(loja.mpVerificadoEm)}</span>:<span className="status amber">Nunca verificado</span>}</td><td><Button secondary disabled={action.busy} onClick={()=>verificar(loja)}>Verificar agora</Button> <Button secondary onClick={()=>setAberta(aberta===loja.id?'':loja.id)}>{aberta===loja.id?'Fechar conta':'Ver conta MP'}</Button></td></tr>})}
  </tbody></table></div>:<Empty>Nenhum estabelecimento conectado ao Mercado Pago ainda. A loja conecta na tela dela, com a conta dela.</Empty>}
  {aberta&&<MpContaPanel estabelecimentoId={aberta} titulo={'Mercado Pago — '+(stores.items.find(x=>x.id===aberta)?.nome||'loja')}/>}
  <h3>Webhooks recentes do Mercado Pago</h3>
  {hooks.items.filter(h=>h.gateway==='mercadopago').length?hooks.items.filter(h=>h.gateway==='mercadopago').slice(0,10).map(h=><div className="activity" key={h.id}><span>{h.tipo||'evento'}{h.estabelecimentoId?' · '+(stores.items.find(x=>x.id===h.estabelecimentoId)?.nome||''):''}</span><span className={'status '+(['confirmado','vinculado'].includes(h.resultado)?'green':'amber')}>{h.resultado}</span><small>{date(h.criadoEm)}</small></div>):<Empty>Nenhum webhook do Mercado Pago recebido ainda — confira a URL e os eventos (Order + Vinculação de aplicações) em Suas integrações.</Empty>}
  </section>;
}

export function OnlinePayments(){
  const pays=useRecords('pagamentosOnline','','','criadoEm',500),stores=useRecords('estabelecimentos','','','',300),hooks=useRecords('webhookEventos','','','criadoEm',50);
  const [de,setDe]=useState(''),[ate,setAte]=useState(''),[loja,setLoja]=useState(''),[status,setStatus]=useState(''),[metodo,setMetodo]=useState('');
  const nome=id=>stores.items.find(x=>x.id===id)?.nome||pays.items.find(x=>x.estabelecimentoId===id)?.estabelecimentoNome||String(id||'').slice(-8);
  const ms=v=>v?.toMillis?v.toMillis():0;
  const filtered=pays.items.filter(x=>(!loja||x.estabelecimentoId===loja)&&(!status||x.status===status)&&(!metodo||x.metodo===metodo)&&(!de||ms(x.criadoEm)>=new Date(de+'T00:00:00-03:00').getTime())&&(!ate||ms(x.criadoEm)<=new Date(ate+'T23:59:59-03:00').getTime()));
  const pagos=filtered.filter(x=>x.status==='pago'),pendentes=filtered.filter(x=>['pendente','criando'].includes(x.status));
  const sum=(rows,k)=>rows.reduce((n,x)=>n+Number(x[k]||0),0);
  const porLoja=[...new Map(filtered.map(x=>[x.estabelecimentoId,x])).keys()].map(id=>{const rows=filtered.filter(x=>x.estabelecimentoId===id),pg=rows.filter(x=>x.status==='pago');return {id,nome:nome(id),qtd:rows.length,pagos:pg.length,total:sum(pg,'totalCentavos'),loja:sum(pg,'parteLojaCentavos'),plataforma:sum(pg,'taxaPlataformaCentavos'),gateway:sum(pg,'taxaGatewayCentavos'),pendente:sum(rows.filter(x=>['pendente','criando'].includes(x.status)),'totalCentavos')}}).sort((a,b)=>b.total-a.total);
  const lojas=[...new Map(pays.items.map(x=>[x.estabelecimentoId,nome(x.estabelecimentoId)])).entries()];
  return <section className="panel"><h2>Pagamentos online — visão completa ADM</h2><p className="muted">Cada pagamento online (Mercado Pago; registros antigos de outro provedor aparecem como legado): quanto o cliente pagou, quanto caiu pra loja, sua taxa da plataforma, taxa do gateway e confirmação do webhook. Totais abaixo só dos pagos no filtro (até 500 carregados).</p>
  <div className="toolbar"><label>De <input type="date" value={de} onChange={e=>setDe(e.target.value)}/></label><label>Até <input type="date" value={ate} onChange={e=>setAte(e.target.value)}/></label>
  <label>Loja <select value={loja} onChange={e=>setLoja(e.target.value)}><option value="">Todas</option>{lojas.map(([id,n])=><option key={id} value={id}>{n}</option>)}</select></label>
  <label>Status <select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todos</option>{Object.entries(payStatus).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  <label>Método <select value={metodo} onChange={e=>setMetodo(e.target.value)}><option value="">Todos</option>{Object.entries(payLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  {(de||ate||loja||status||metodo)&&<Button secondary onClick={()=>{setDe('');setAte('');setLoja('');setStatus('');setMetodo('')}}>Limpar filtros</Button>}</div>
  <div className="metrics"><Metric label="Cliente pagou (pagos)" value={brl(sum(pagos,'totalCentavos'))} detail={pagos.length+' pagamentos'}/><Metric label="Caiu pras lojas" value={brl(sum(pagos,'parteLojaCentavos'))}/><Metric label="Sua taxa plataforma" value={brl(sum(pagos,'taxaPlataformaCentavos'))}/><Metric label="Taxa gateway" value={brl(sum(pagos,'taxaGatewayCentavos'))}/><Metric label="Pendentes" value={brl(sum(pendentes,'totalCentavos'))} detail={pendentes.length+' aguardando'}/></div>
  <h3>Extrato por loja</h3>{porLoja.length?<div className="table-wrap"><table><thead><tr><th>Loja</th><th>Pagamentos</th><th>Pagos</th><th>Cliente pagou</th><th>Parte loja</th><th>Sua taxa</th><th>Gateway</th><th>Pendente</th></tr></thead><tbody>{porLoja.map(x=><tr key={x.id}><td>{x.nome}</td><td>{x.qtd}</td><td>{x.pagos}</td><td>{brl(x.total)}</td><td>{brl(x.loja)}</td><td>{brl(x.plataforma)}</td><td>{brl(x.gateway)}</td><td>{brl(x.pendente)}</td></tr>)}</tbody></table></div>:<Empty>Nenhum pagamento online no filtro.</Empty>}
  <h3>Pagamentos</h3><State state={pays}>{filtered.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Loja</th><th>Pedido</th><th>Método</th><th>Total cliente</th><th>Parte loja</th><th>Plataforma</th><th>Gateway</th><th>Status</th><th>Webhook</th></tr></thead><tbody>{filtered.map(x=><tr key={x.id}><td>{date(x.criadoEm)}</td><td>{x.estabelecimentoNome||nome(x.estabelecimentoId)}</td><td>#{String(x.pedidoId||'').slice(-8)}<br/><small>{x.gateway==='asaas'?'Legado (não usado em pedidos novos)':'Mercado Pago'}{x.gatewayId?' · '+String(x.gatewayId).slice(-10):''}</small></td><td>{payLabels[x.metodo]||x.metodo}</td><td>{brl(x.totalCentavos)}</td><td>{brl(x.parteLojaCentavos)}</td><td>{brl(x.taxaPlataformaCentavos)}</td><td>{brl(x.taxaGatewayCentavos)}</td><td><span className={'status '+(x.status==='pago'?'green':x.status==='erro'?'red':'amber')}>{payStatus[x.status]||x.status}</span>{x.pagoEm&&<><br/><small>{date(x.pagoEm)}</small></>}</td><td>{x.webhookStatus==='confirmado'?<>Confirmado<br/><small>{date(x.webhookEm)}</small></>:x.status==='pago'?'Confirmado (legado)':'Aguardando'}</td></tr>)}</tbody></table></div>:<Empty>Nenhum pagamento online ainda. Ligue o pagamento online em Configurações e conecte a loja ao Mercado Pago.</Empty>}</State>
  <h3>Webhooks recentes</h3>{hooks.items.length?hooks.items.slice(0,10).map(h=><div className="activity" key={h.id}><span>{h.gateway==='asaas'?'Legado':'Mercado Pago'} · {h.tipo||'evento'} · pedido #{String(h.pedidoId||'').slice(-8)}</span><span className={'status '+(h.resultado==='confirmado'?'green':'amber')}>{h.resultado}</span><small>{date(h.criadoEm)}</small></div>):<Empty>Nenhum webhook recebido ainda.</Empty>}
  </section>;
}



// Conciliação (Fase 3): somente leitura sobre a janela carregada.
// Aponta divergências p/ conferência humana; nada é corrigido,
// baixado ou marcado pago automaticamente aqui.
export function ConciliacaoAdm(){
  const pedidos=useRecords('pedidos','','','criadoEm',500),pays=useRecords('pagamentosOnline','','','criadoEm',500),
    cobrancas=useRecords('cobrancasPlataforma','','','criadoEm',500),repasses=useRecords('repassesMotoboy','','','criadoEm',200),
    hooks=useRecords('webhookEventos','','','criadoEm',50),stores=useRecords('estabelecimentos','','','',300);
  const [categoria,setCategoria]=useState('');
  const carregando=[pedidos,pays,cobrancas,repasses,hooks].some(x=>x.loading);
  const erro=[pedidos,pays,cobrancas,repasses,hooks].some(x=>x.error);
  const {itens,resumo}=reconcileFinance({pedidos:pedidos.items,pagamentos:pays.items,cobrancas:cobrancas.items,repasses:repasses.items,webhooks:hooks.items});
  const filtrados=itens.filter(i=>!categoria||i.categoria===categoria);
  const nomeLoja=id=>stores.items.find(x=>x.id===id)?.nome||String(id||'').slice(-8)||'—';
  const sev={critica:'red',alta:'amber',media:'amber'};
  return <section className="panel"><h2>Conciliação financeira — divergências</h2>
  <p className="muted">Somente leitura: cruza pedidos, pagamentos, cobranças da plataforma, repasses e webhooks já registrados e aponta o que não fecha. Nada é corrigido, baixado ou marcado pago automaticamente — cada item pede conferência humana (e, quando envolver dinheiro, confirmação no Mercado Pago). Janela carregada: até 500 pedidos/pagamentos/cobranças, 200 repasses e 50 webhooks mais recentes; item “sem correspondente” pode ser efeito da janela.</p>
  {erro&&<Notice message={{error:true,text:'Uma ou mais consultas falharam; a conciliação pode estar incompleta.'}}/>}
  <div className="metrics">
    <Metric label="Divergências na janela" value={carregando?'—':resumo.total}/>
    <Metric label="Críticas" value={carregando?'—':resumo.criticas} detail="Pedido sem pagamento, duplicado, cancelado pago, contestação"/>
    <Metric label="Pedidos sem pagamento" value={carregando?'—':(resumo.porCategoria.pedido_sem_pagamento||0)}/>
    <Metric label="Pendentes antigos" value={carregando?'—':(resumo.porCategoria.pendente||0)} detail="Cobrança/repasse aguardando há mais de 24h ou expirado"/>
  </div>
  <div className="toolbar"><label>Categoria <select value={categoria} onChange={e=>setCategoria(e.target.value)}><option value="">Todas</option>{Object.entries(reconciliationCategories).map(([k,v])=><option key={k} value={k}>{v} ({resumo.porCategoria[k]||0})</option>)}</select></label><span className="muted">{filtrados.length} item(ns)</span></div>
  {carregando?<Empty>Carregando registros…</Empty>:filtrados.length?<div className="table-wrap"><table><thead><tr><th>Severidade</th><th>Categoria</th><th>Referência</th><th>Loja</th><th>Valor</th><th>O que não fecha</th></tr></thead><tbody>
  {filtrados.slice(0,100).map((i,idx)=><tr key={idx}><td><span className={'status '+sev[i.severidade]}>{i.severidade}</span></td><td>{reconciliationCategories[i.categoria]}</td><td>{i.referencia}</td><td>{nomeLoja(i.estabelecimentoId)}</td><td>{i.valorCentavos==null?'—':brl(i.valorCentavos)}</td><td>{i.detalhe}</td></tr>)}
  </tbody></table></div>:<Empty>Nenhuma divergência nesta categoria na janela carregada.</Empty>}
  {filtrados.length>100&&<p className="muted">Mostrando 100 de {filtrados.length}; filtre por categoria.</p>}
  </section>;
}

export function SaldoRepasses(){
  const recargas=useRecords('recargasSaldo','','','criadoEm',200),repasses=useRecords('repassesMotoboy','','','criadoEm',200),action=useAction();
  const pagas=recargas.items.filter(x=>x.status==='pago'),pend=repasses.items.filter(x=>x.status!=='pago'&&x.status!=='enviado');
  const sum=(rows,k)=>rows.reduce((n,x)=>n+Number(x[k]||0),0);
  return <section className="panel"><h2>Repasses ao motoboy (sem saldo prévio)</h2><p className="muted">Chamar motoboy não exige depósito: ao entregar, nasce o repasse Pix do líquido do motoboy a debitar da conta Mercado Pago da loja (taxas da plataforma já descontadas no split/cobrança). Repasse só sai com Payouts MP liberado — pendente nunca é marcado pago sem confirmação. Recargas abaixo são histórico do modelo antigo.</p><Notice message={action.message}/>
  <div className="metrics"><Metric label="Recargas creditadas" value={brl(sum(pagas,'valorCentavos'))} detail={pagas.length+' recargas'}/><Metric label="Taxa gateway recargas" value={brl(sum(pagas,'taxaGatewayCentavos'))}/><Metric label="Repasses pendentes" value={brl(sum(pend,'valorCentavos'))} detail={pend.length+' aguardando'}/><Metric label="Repasses enviados" value={brl(sum(repasses.items.filter(x=>x.status==='enviado'||x.status==='pago'),'valorCentavos'))}/></div>
  <h3>Recargas antigas (somente histórico)</h3>{recargas.items.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Loja</th><th>Método</th><th>Saldo creditado</th><th>Gateway</th><th>Total pago</th><th>Status</th></tr></thead><tbody>{recargas.items.map(x=><tr key={x.id}><td>{date(x.criadoEm)}</td><td>{x.estabelecimentoNome||String(x.estabelecimentoId||'').slice(-8)}</td><td>{payLabels[x.metodo]||x.metodo}</td><td>{brl(x.valorCentavos)}</td><td>{brl(x.taxaGatewayCentavos)}</td><td>{brl(x.totalCentavos)}</td><td>{x.status}</td></tr>)}</tbody></table></div>:<Empty>Nenhuma recarga ainda.</Empty>}
  <h3>Repasses ao motoboy (só líquido)</h3>{repasses.items.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Entrega</th><th>Líquido motoboy</th><th>Status</th><th>Ação</th></tr></thead><tbody>{repasses.items.map(x=><tr key={x.id}><td>{date(x.criadoEm)}</td><td>#{String(x.entregaId||x.id).slice(-8)}</td><td>{brl(x.valorCentavos)}</td><td>{x.status}{x.motivo?' · '+x.motivo:''}</td><td>{x.status==='pendente'&&<Button secondary disabled={action.busy} onClick={()=>action.run(()=>call('processarRepasseMotoboy',{id:x.id}),'Repasse processado.')}>Processar Pix</Button>}</td></tr>)}</tbody></table></div>:<Empty>Nenhum repasse ainda.</Empty>}
  </section>;
}
export function StoreOnlineFinance({access}){
  const pays=useRecords('pagamentosOnline','estabelecimentoId',access.entidadeId,'criadoEm',500);
  const recargas=useRecords('recargasSaldo','estabelecimentoId',access.entidadeId,'criadoEm',100);
  const loja=useDoc('estabelecimentos',access.entidadeId);
  const [de,setDe]=useState(''),[ate,setAte]=useState(''),[status,setStatus]=useState(''),[metodo,setMetodo]=useState('');
  const ms=v=>v?.toMillis?v.toMillis():0;
  const rows=pays.items.filter(x=>(!status||x.status===status)&&(!metodo||x.metodo===metodo)&&(!de||ms(x.criadoEm)>=new Date(de+'T00:00:00-03:00').getTime())&&(!ate||ms(x.criadoEm)<=new Date(ate+'T23:59:59-03:00').getTime()));
  const s=summarizeStorePayments(rows);
  const conta=loja.item?.mpConta,quem=conta?[conta.nome,conta.nickname&&'@'+conta.nickname,conta.emailMascarado].filter(Boolean).join(' · '):'';
  const exportar=()=>{const blob=new Blob(['\ufeff'+storePaymentsCsv(rows,v=>date(v))],{type:'text/csv;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='financeiro-loja.csv';a.click();URL.revokeObjectURL(a.href)};
  return <><MpContaPanel estabelecimentoId={access.entidadeId}/><section className="panel"><h2>Mercado Pago — suas transações na plataforma</h2>
  <p className="muted">Só transações da sua loja{quem?<> na conta conectada <strong>{quem}</strong></>:''}. “Recebido do cliente” é o pagamento aprovado; “a receber na sua conta” é a sua parte após as taxas. A liberação do saldo segue o prazo da sua conta Mercado Pago — aqui mostramos o status registrado e a confirmação do webhook, não o saldo já liberado lá.</p>
  <div className="toolbar"><label>De <input type="date" value={de} onChange={e=>setDe(e.target.value)}/></label><label>Até <input type="date" value={ate} onChange={e=>setAte(e.target.value)}/></label>
  <label>Status <select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todos</option>{Object.entries(payStatus).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  <label>Método <select value={metodo} onChange={e=>setMetodo(e.target.value)}><option value="">Todos</option>{Object.entries(payLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  <Button secondary disabled={!rows.length} onClick={exportar}>Exportar CSV</Button></div>
  <div className="metrics"><Metric label="A receber na sua conta MP" value={brl(s.aReceberLojaCentavos)} detail={s.pagosQtd+' pagamentos aprovados no filtro'}/><Metric label="Recebido do cliente" value={brl(s.recebidoClienteCentavos)}/><Metric label="Taxa plataforma" value={brl(s.taxaPlataformaCentavos)}/><Metric label="Taxa gateway" value={brl(s.taxaGatewayCentavos)}/><Metric label="Aguardando pagamento" value={brl(s.pendenteCentavos)} detail={s.pendentesQtd+' pendentes'}/><Metric label="Motoboy sem saldo prévio" value={loja.item?.mpConectado?'MP conectado':'Conectar MP'} detail="Repasse sai da conta MP da loja"/></div>
  <State state={pays}>{rows.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Pedido</th><th>Método</th><th>Cliente pagou</th><th>Sua parte</th><th>Plataforma</th><th>Gateway</th><th>Status</th><th>Webhook</th></tr></thead><tbody>{rows.map(x=><tr key={x.id}><td>{date(x.criadoEm)}</td><td>#{String(x.pedidoId||'').slice(-8)}</td><td>{payLabels[x.metodo]||x.metodo}</td><td>{brl(x.totalCentavos)}</td><td>{brl(x.parteLojaCentavos)}</td><td>{brl(x.taxaPlataformaCentavos)}</td><td>{brl(x.taxaGatewayCentavos)}</td><td><span className={'status '+(x.status==='pago'?'green':x.status==='erro'?'red':'amber')}>{payStatus[x.status]||x.status}</span>{x.pagoEm&&<><br/><small>{date(x.pagoEm)}</small></>}</td><td>{x.webhookStatus==='confirmado'?<>Confirmado<br/><small>{date(x.webhookEm)}</small></>:x.status==='pago'?'Confirmado':'Aguardando'}</td></tr>)}</tbody></table></div>:<Empty>Nenhuma transação online ainda. Conecte o Mercado Pago da loja e receba o primeiro pedido pago online.</Empty>}</State>
  <h3>Recargas antigas (somente histórico)</h3>{recargas.items.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Método</th><th>Saldo creditado</th><th>Gateway</th><th>Total pago</th><th>Status</th></tr></thead><tbody>{recargas.items.map(x=><tr key={x.id}><td>{date(x.criadoEm)}</td><td>{payLabels[x.metodo]||x.metodo}</td><td>{brl(x.valorCentavos)}</td><td>{brl(x.taxaGatewayCentavos)}</td><td>{brl(x.totalCentavos)}</td><td>{x.status==='pago'?'Creditado':x.status}</td></tr>)}</tbody></table></div>:<Empty>Nenhuma recarga ainda.</Empty>}
  </section></>;
}
export function Finance({access}){
  const admin=access.papel==='adm',[size,setSize]=useState(100),[secao,setSecao]=useState(admin?'extrato':'mp'),state=useRecords('lancamentos',admin?'':'estabelecimentoId',admin?'':access.entidadeId,'criadoEm',size,secao==='extrato'),entregas=useRecords('entregas',admin?'':'__none__',admin?'':'x','criadoEm',100,admin&&secao==='historico'),fins=useRecords('entregasFinanceiro',admin?'':'__none__',admin?'':'x','criadoEm',100,admin&&secao==='historico');const visible=admin?state.items:state.items.filter(x=>['credito','credito_recarga_mp','debito_reserva','estorno','conciliacao'].includes(x.tipo));
  const secoes=admin?[['extrato','Extrato'],['conciliacao','Conciliação'],['mp','Gestão Mercado Pago'],['repasses','Repasses'],['pagamentos','Pagamentos online'],['cobranca','Cobrança da plataforma'],['historico','Histórico por entrega']]:[['extrato','Extrato'],['mp','Mercado Pago'],['cobranca','Cobrança da plataforma']];
  const sum=t=>state.items.filter(x=>x.tipo===t).reduce((s,x)=>s+Number(x.valorCentavos||0),0);
  return <Page title="Financeiro" subtitle="Mercado Pago e cobrança da plataforma. Extrato e saldo antigos são somente histórico, sem nova recarga."><div className="metrics"><Metric label="Créditos legados" value={state.loading||state.error?'—':brl(sum('credito')+sum('credito_recarga_mp'))} detail="Nos registros carregados"/><Metric label="Reservas legadas" value={state.loading||state.error?'—':brl(-sum('debito_reserva'))} detail="Nos registros carregados"/><Metric label={admin?'Taxas da plataforma':'Estornos legados'} value={state.loading||state.error?'—':brl(sum(admin?'taxa_plataforma':'estorno'))} detail="Nos registros carregados"/>{admin&&<Metric label="Repasses a pagar registrados" value={state.loading||state.error?'—':brl(sum('repasse_a_pagar'))} detail="Não representa pagamento realizado"/>}</div>
    <nav className="home-cats" aria-label="Seções do financeiro">{secoes.map(([k,l])=><button key={k} type="button" aria-pressed={secao===k} className={secao===k?'selected':''} onClick={()=>setSecao(k)}>{l}</button>)}</nav>
    {secao==='extrato'&&<section className="panel"><State state={state}>{visible.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Tipo</th><th>Identificador da entrega</th><th>Justificativa</th><th>Valor</th></tr></thead><tbody>{visible.map(x=><tr key={x.id}><td>{date(x.criadoEm)}</td><td>{types[x.tipo]||x.tipo}</td><td>{x.entregaId?.slice(-8)||'—'}</td><td>{x.motivo||'—'}</td><td className={x.valorCentavos<0?'negative':''}>{brl(x.valorCentavos)}</td></tr>)}</tbody></table></div>:<Empty/>}</State><More count={state.items.length} size={size} setSize={setSize}/></section>}
    {!admin&&secao==='mp'&&<StoreOnlineFinance access={access}/>}{admin&&secao==='conciliacao'&&<ConciliacaoAdm/>}{admin&&secao==='mp'&&<MercadoPagoGestao/>}{admin&&secao==='repasses'&&<SaldoRepasses/>}{admin&&secao==='pagamentos'&&<OnlinePayments/>}{secao==='cobranca'&&<Billing access={access}/>}{admin&&secao==='historico'&&<section className="panel"><h2>Histórico completo por entrega</h2><State state={entregas}>{entregas.items.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Entrega</th><th>Loja</th><th>Status</th><th>Total loja</th><th>Taxa fixa</th><th>Líquido motoboy</th></tr></thead><tbody>{entregas.items.map(r=>{const f=fins.items.find(x=>x.id===r.id),taxa=f?.taxaCentavos??r.taxaCentavos,rep=f?.repasseCentavos??r.repasseCentavos;return <tr key={r.id}><td>{date(r.criadoEm)}</td><td>#{r.id.slice(-8)}</td><td>{r.estabelecimentoNome}</td><td>{statusLabel[r.status]||r.status}</td><td>{r.totalCentavos==null?'—':brl(r.totalCentavos)}</td><td>{taxa==null?'—':brl(taxa)}</td><td>{rep==null?'—':brl(rep)}</td></tr>})}</tbody></table></div>:<Empty/>}</State></section>}
  </Page>
}
export function Rates(){
  const state=useDoc('config','tarifasV2'),gw=useDoc('config','pagamentoOnline');
  return <Page title="Configurações" subtitle="Parâmetros de tarifação. Afetam apenas novas cotações."><State state={state}><RatesForm key={state.item?.atualizadoEm?.toMillis?.()||'default'} initial={state.item}/></State><GatewayForm key={gw.item?.atualizadoEm?.toMillis?.()||'gw'} initial={gw.item}/></Page>
}
function GatewayForm({initial}){
  const [data,setData]=useState({ativo:initial?.ativo===true,gateway:initial?.gateway||'mercadopago',pixPct:(initial?.pixBps??99)/100,debitoPct:(initial?.debitoBps??199)/100,cartaoPct:(initial?.cartaoBps??398)/100,repassar:initial?.repassarTaxaGateway!==false}),action=useAction();
  return <form className="panel form" onSubmit={e=>{e.preventDefault();action.run(()=>call('salvarPagamentoOnline',{ativo:data.ativo,gateway:'mercadopago',pixBps:Math.round(Number(data.pixPct)*100),debitoBps:Math.round(Number(data.debitoPct)*100),cartaoBps:Math.round(Number(data.cartaoPct)*100),pixFixoCentavos:215,cartaoFixoCentavos:0,repassarTaxaGateway:data.repassar,carteiraPlataforma:initial?.carteiraPlataforma||''}),data.ativo?'Pagamento online ATIVADO.':'Pagamento online desligado.')}}>
  <h2>Pagamento online (Mercado Pago)</h2><p className="muted">Pix, débito e crédito com split: loja recebe produtos+entrega, sua taxa (R$ 2,99 + R$ 1 fixo da entrega) cai separada e a taxa do gateway é repassada por cima — seu líquido fica protegido. Sem dinheiro/boleto no online. Credenciais só nos Secrets MP_ACCESS_TOKEN, MP_CLIENT_ID, MP_CLIENT_SECRET, MP_WEBHOOK_SECRET e MP_REDIRECT_URI. Cada loja conecta a conta dela pelo OAuth.</p>
  <label className="check"><input type="checkbox" checked={data.ativo} onChange={e=>setData({...data,ativo:e.target.checked})}/> <strong>Ativar pagamento online</strong> (desligado = pagamento direto ao restaurante)</label>
  <p className="status green">Provedor único: Mercado Pago. Novos pedidos não oferecem dinheiro, Pix direto, cartão na entrega, vale ou outro provedor.</p><div className="form-grid">
  <Field label="Taxa Pix gateway (%)"><input type="number" step=".01" min="0" value={data.pixPct} onChange={e=>setData({...data,pixPct:e.target.value})}/></Field>
  <Field label="Taxa débito gateway (%)"><input type="number" step=".01" min="0" value={data.debitoPct} onChange={e=>setData({...data,debitoPct:e.target.value})}/></Field>
  <Field label="Taxa crédito gateway (%)"><input type="number" step=".01" min="0" value={data.cartaoPct} onChange={e=>setData({...data,cartaoPct:e.target.value})}/></Field></div>
  <label className="check"><input type="checkbox" checked={data.repassar} onChange={e=>setData({...data,repassar:e.target.checked})}/> Repassar taxa do gateway ao cliente (recomendado)</label>
  <Button disabled={action.busy}>{action.busy?'Salvando...':'Salvar pagamento online'}</Button><Notice message={action.message}/></form>;
}
function RatesForm({initial}){
  const defaults={minimoCentavos:800,baseCentavos:500,porKmCentavos:200,paradaExtraCentavos:300,taxaEntregaPlataformaCentavos:100,taxaPedidoCentavos:299,taxaEntregaPropriaCentavos:100},[data,setData]=useState(Object.fromEntries(Object.keys(defaults).map(k=>[k,(initial?.[k]??defaults[k])/100]))),action=useAction();
  return <form className="panel form" onSubmit={e=>{e.preventDefault();action.run(()=>call('salvarTarifas',Object.fromEntries(Object.entries(data).map(([k,v])=>[k,Math.round(Number(v)*100)]))))}}><h2>Tarifas de entrega</h2><Notice message={action.message}/><div className="form-grid">{Object.entries({minimoCentavos:'Tarifa mínima (R$)',baseCentavos:'Tarifa base (R$)',porKmCentavos:'Valor por km (R$)',paradaExtraCentavos:'Parada adicional (R$)',taxaEntregaPlataformaCentavos:'Taxa fixa entrega plataforma (R$)',taxaPedidoCentavos:'Taxa por pedido do cardápio (R$)',taxaEntregaPropriaCentavos:'Taxa entrega própria da loja (R$)'}).map(([k,label])=><Field key={k} label={label} required><input type="number" min={k==='minimoCentavos'?0.01:0} max={10000} step=".01" required value={data[k]} onChange={e=>setData({...data,[k]:e.target.value})}/></Field>)}</div><Button disabled={action.busy}>Salvar tarifas</Button></form>;
}

function MercadoPagoLoja({access}){
  const action=useAction();
  const loja=useDoc('estabelecimentos',access.entidadeId);
  const conta=loja.item?.mpConta,quem=conta?[conta.nome,conta.nickname&&'@'+conta.nickname,conta.emailMascarado].filter(Boolean).join(' · '):'';
  const conectar=async()=>{
    if(!window.confirm('Antes de abrir o Mercado Pago: confira que você está logado na conta Mercado Pago DA LOJA (não na sua conta pessoal). A tela oficial do Mercado Pago pode pedir login ou QR Code de segurança — é assim mesmo. Se abrir já logado em outra conta, saia dela no Mercado Pago e entre com a da loja. Continuar?'))return;
    let r=await action.run(()=>call('iniciarConexaoMercadoPago',{}),'Abrindo Mercado Pago…');
    if(r?.precisaConfirmar){
      const atual=r.contaAtual?[r.contaAtual.nome,r.contaAtual.nickname&&'@'+r.contaAtual.nickname,r.contaAtual.emailMascarado].filter(Boolean).join(' · ')||('ID '+r.contaAtual.userId):'conta atual';
      if(!window.confirm('Já existe uma conta conectada: '+atual+'. Trocar pela conta que você autorizar agora no Mercado Pago?'))return;
      r=await action.run(()=>call('iniciarConexaoMercadoPago',{confirmarTroca:true}),'Abrindo Mercado Pago…');
    }
    if(r?.url)window.open(r.url,'_blank');
  };
  return <section className="panel form"><h2>Mercado Pago da loja</h2>
  {loja.item?.mpConectado?<>
    <p>✓ Conta Mercado Pago conectada{quem?<> : <strong>{quem}</strong></>:''}{conta?.userId?<> · ID {conta.userId}</>:loja.item?.mpUserId?<> · ID {loja.item.mpUserId}</>:''}{loja.item?.mpConectadoEm?<> · desde {date(loja.item.mpConectadoEm)}</>:''}</p>
    {!quem&&<p className="muted">Conexão antiga sem identificação gravada — toque em “Verificar conta conectada” para o Mercado Pago confirmar de quem é.</p>}
    <div className="toolbar">
      <Button secondary disabled={action.busy} onClick={async()=>{const r=await action.run(()=>call('verificarConexaoMercadoPago',{}),'Verificando no Mercado Pago…');if(r?.valida)action.run(async()=>r,'Conta confirmada no Mercado Pago: '+[r.conta.nome,r.conta.nickname&&'@'+r.conta.nickname,r.conta.emailMascarado].filter(Boolean).join(' · ')+' (ID '+r.conta.userId+')');else if(r)action.run(async()=>r,r.mensagem)}}>Verificar conta conectada</Button>
      <Button secondary disabled={action.busy} onClick={conectar}>Trocar conta</Button>
      <Button secondary disabled={action.busy} onClick={async()=>{if(window.confirm('Desconectar o Mercado Pago desta loja? Pagamento online para até reconectar.'))await action.run(()=>call('desconectarMercadoPago',{}),'Mercado Pago desconectado.')}}>Desconectar</Button>
    </div>
  </>:<>
    <p>Conecte a conta Mercado Pago <strong>da loja</strong> para receber Pix/débito/crédito online com split automático. Confira que está logado na conta da loja — a tela oficial do Mercado Pago pode pedir login ou QR Code de segurança.</p>
    <Button secondary disabled={action.busy} onClick={conectar}>Conectar Mercado Pago</Button>
  </>}
  <Notice message={action.message}/>
  <p className="muted"><strong>Sem saldo prévio:</strong> não precisa depositar para chamar motoboy. Ao confirmar a entrega, a loja autoriza o repasse do líquido do motoboy pela conta Mercado Pago dela, já descontadas as taxas da plataforma. O envio Pix depende da liberação de Payouts pelo Mercado Pago; até lá o repasse fica pendente registrado, nunca marcado pago sem confirmação.</p>
  <p className="muted">Créditos e recargas antigas ficam apenas no extrato histórico do Financeiro; não há nova recarga de saldo.</p>
  </section>;
}
export function StoreProfile({access}){
  const s=useDoc('estabelecimentos',access.entidadeId);
  return <Page title="Minha loja" subtitle="Edite os dados, o endereço e a posição do ícone da sua loja no mapa."><State state={s}>{s.item?<StoreProfileForm key={s.item.id} item={s.item}/>:<Empty>Loja não encontrada.</Empty>}</State></Page>;
}
function StoreProfileForm({item}){
  const action=useAction();
  const [data,setData]=useState({nome:item.nome||'',responsavel:item.responsavel||'',celular:maskPhone(item.celularNorm||item.celular),email:item.email||'',cidade:item.cidade||'',endereco:item.endereco||'',cerca:item.cerca||null});
  const set=(k,v)=>setData(x=>({...x,[k]:v}));
  const field=(k,label,opts={})=><Field label={label} required={opts.required}><input {...opts} value={data[k]} onChange={e=>set(k,k==='celular'?maskPhone(e.target.value):e.target.value)}/></Field>;
  const submit=async e=>{e.preventDefault();await action.run(()=>call('salvarMinhaLoja',data),'Dados da loja salvos. O ícone e o endereço já valem no mapa e nas entregas.')};
  return <form className="panel form" onSubmit={submit}>
    <h2>Dados da loja</h2>
    <div className="form-grid">{field('nome','Nome da loja',{required:true})}{field('responsavel','Responsável',{required:true})}{field('celular','Telefone / WhatsApp',{required:true,inputMode:'tel',placeholder:'(16) 99999-9999',autoComplete:'tel'})}{field('email','E-mail de contato (opcional)',{type:'email'})}</div>
    <p className="muted">CPF/CNPJ de login: {maskDocument(item.documentoNorm||item.documento||item.cpf)||'—'}{item.slug?' · Link da loja: /cardapio/'+item.slug:''} — documento e link são alterados só pela administração.</p>
    <h2>Endereço de coleta</h2>
    <div className="form-grid">{field('cidade','Cidade / UF',{required:true})}
    <Field label="Endereço completo de coleta" required><AddressInput required placeholder="Digite e escolha o endereço na lista" value={data.endereco} onChange={v=>set('endereco',v)} onSelect={sel=>setData(x=>{const cerca=x.cerca?.tipo==='poligono'&&x.cerca.pontos?.length?{tipo:'poligono',pontos:(()=>{const c={lat:x.cerca.pontos.reduce((n,p)=>n+Number(p.lat),0)/x.cerca.pontos.length,lng:x.cerca.pontos.reduce((n,p)=>n+Number(p.lng),0)/x.cerca.pontos.length};return x.cerca.pontos.map(p=>({lat:Number(p.lat)+sel.lat-c.lat,lng:Number(p.lng)+sel.lng-c.lng}))})()}:{tipo:'circulo',lat:sel.lat,lng:sel.lng,raio:Number(x.cerca?.raio)||300};return {...x,endereco:sel.endereco,...(sel.cidadeUf?{cidade:sel.cidadeUf}:{}),cerca}})}/><small>Escolha na lista para preencher cidade/UF e levar o ícone da loja para o endereço.</small></Field></div>
    <h2>Ícone da loja no mapa</h2>
    <p className="muted">Arraste o ícone da loja (ou clique no mapa) para reposicionar. É essa posição que aparece no mapa operacional e serve de origem das entregas.</p>
    <FenceEditor key={data.cerca?.lat!=null?data.cerca.lat+','+data.cerca.lng:'sem-centro'} value={data.cerca} onChange={v=>set('cerca',v)}/>
    <div className="toolbar"><Button disabled={action.busy}>{action.busy?'Salvando…':'Salvar dados da loja'}</Button></div>
    <Notice message={action.message}/>
  </form>;
}
