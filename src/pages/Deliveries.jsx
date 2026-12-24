import React,{useState} from 'react';
import {Link} from 'react-router-dom';
import {call,brl,date,statusLabel,useAction,useRecords,useDoc} from '../services';
import {Page,Field,Button,Notice,State,Search,Empty,More,Metric} from '../components/UI';
const cancellable=['cotacao_pendente','cotada','aguardando_motoboy','aceita'];
export function Deliveries({access}){
  const admin=access.papel==='adm',[size,setSize]=useState(100),[search,setSearch]=useState(''),[status,setStatus]=useState(''),[selected,setSelected]=useState(null);
  const state=useRecords('entregas',admin?'':'estabelecimentoId',admin?'':access.entidadeId,'criadoEm',size),action=useAction();
  const rows=state.items.filter(r=>(!status||r.status===status)&&[r.estabelecimentoNome,r.id,r.coleta,...(r.destinos||[])].some(x=>String(x||'').toLowerCase().includes(search.toLowerCase())));
  return <Page title="Entregas" subtitle={admin?'Acompanhe solicitações, cotações e ocorrências.':'Acompanhe e confirme suas solicitações.'} action={!admin&&<Link className="btn" to="/loja/nova-entrega">+ Nova entrega</Link>}>
    <Notice message={action.message}/>
    {selected&&<section className="panel detail"><div className="toolbar"><h2>Detalhes · {selected.id.slice(-8)}</h2><Button secondary onClick={()=>setSelected(null)}>Fechar</Button></div><p><strong>Coleta:</strong> {selected.coleta}</p><strong>Destinos</strong><ol>{selected.destinos?.map((x,i)=><li key={i}>{x}</li>)}</ol><p>{selected.observacoes||'Sem observações.'}</p><p>{selected.comprovacao&&'Confirmação: '+selected.comprovacao}</p></section>}
    <section className="panel"><div className="toolbar"><Search value={search} onChange={setSearch} placeholder="Buscar entrega ou endereço"/><select aria-label="Status" value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todos os status</option>{Object.entries(statusLabel).map(([k,label])=><option value={k} key={k}>{label}</option>)}</select></div>
      <State state={state}>{!rows.length?<Empty>Nenhuma entrega para este filtro.</Empty>:<div className="table-wrap"><table><thead><tr><th>Entrega</th><th>Estabelecimento</th><th>Data</th><th>Status</th><th>Valor</th><th>Ações</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>#{r.id.slice(-8)}</strong><small>{r.destinos?.length||0} parada(s) • {r.distanciaMetros?r.distanciaMetros/1000+' km':'Distância pendente'}</small></td><td>{r.estabelecimentoNome}</td><td>{date(r.criadoEm)}</td><td><span className={'status '+(r.status==='entregue'?'green':r.status==='cancelada'?'red':'amber')}>{statusLabel[r.status]||r.status}</span></td><td>{r.totalCentavos==null?'—':brl(r.totalCentavos)}</td><td><div className="row-actions"><Button secondary onClick={()=>setSelected(r)}>Detalhes</Button>
        {admin&&r.status==='cotacao_pendente'&&<Button disabled={action.busy} onClick={()=>{const km=window.prompt('Distância total conferida (km):');if(km===null||km.trim()==='')return;action.run(()=>call('cotarManual',{id:r.id,distanciaMetros:Math.round(Number(km.replace(',','.'))*1000)}))}}>Cotar</Button>}
        {!admin&&r.status==='cotada'&&<Button disabled={action.busy} onClick={()=>{if(window.confirm('Confirmar entrega e reservar '+brl(r.totalCentavos)+' do saldo?'))action.run(()=>call('confirmarEntrega',{id:r.id}))}}>Confirmar</Button>}
        {cancellable.includes(r.status)&&(admin||r.status!=='aceita')&&<Button danger disabled={action.busy} onClick={()=>{const motivo=window.prompt('Motivo do cancelamento:');if(motivo)action.run(()=>call('cancelarEntrega',{id:r.id,motivo}))}}>Cancelar</Button>}
      </div></td></tr>)}</tbody></table></div>}</State><More count={state.items.length} size={size} setSize={setSize}/></section>
  </Page>;
}
export function NewDelivery({access}){
  const store=useDoc('estabelecimentos',access.entidadeId),[destinations,setDestinations]=useState(['']),[notes,setNotes]=useState(''),[requestId,setRequestId]=useState(()=>crypto.randomUUID()),[result,setResult]=useState(null),action=useAction();
  const update=(i,v)=>{setDestinations(x=>x.map((d,j)=>i===j?v:d));setRequestId(crypto.randomUUID())};
  return <Page title="Nova entrega" subtitle="Solicite uma cotação antes de confirmar." action={<Link className="btn secondary" to="/loja/entregas">Minhas entregas</Link>}>
    <Notice message={action.message}/><State state={store}>{store.item&&<div className="metrics"><Metric label="Saldo disponível" value={store.item.financeiroRevisado?brl(store.item.saldoCentavos):'Em conciliação'} detail="A reserva ocorre apenas após confirmação."/><Metric label="Estabelecimento" value={store.item.nome}/></div>}</State>
    {result?<section className="panel"><h2>Solicitação registrada</h2><p>{statusLabel[result.status]||result.status}. Consulte o preço e confirme na lista de entregas. Seu saldo ainda não foi debitado.</p><Link className="btn" to="/loja/entregas">Abrir minhas entregas</Link></section>:<form className="panel form" onSubmit={async e=>{e.preventDefault();const r=await action.run(()=>call('solicitarEntrega',{destinos:destinations,observacoes:notes,requestId}),'Solicitação registrada.');if(r)setResult(r)}}>
      <h2>Coleta</h2><p>{store.item?.endereco||'Carregando endereço cadastrado…'}</p><h2>Destinos</h2>
      {destinations.map((d,i)=><div key={i} className="destination"><Field label={'Endereço completo '+(i+1)} required><input required minLength={8} maxLength={350} value={d} onChange={e=>update(i,e.target.value)} placeholder="Rua, número, bairro, cidade e UF"/></Field>{destinations.length>1&&<Button secondary type="button" onClick={()=>{setDestinations(x=>x.filter((_,j)=>i!==j));setRequestId(crypto.randomUUID())}}>Remover</Button>}</div>)}
      {destinations.length<10&&<Button secondary type="button" onClick={()=>{setDestinations(x=>[...x,'']);setRequestId(crypto.randomUUID())}}>+ Adicionar parada</Button>}
      <Field label="Observações"><textarea maxLength={500} value={notes} onChange={e=>{setNotes(e.target.value);setRequestId(crypto.randomUUID())}}/></Field>
      <p className="muted">A distância será calculada no servidor quando o serviço estiver configurado. Caso contrário, o administrador realizará a cotação.</p><Button disabled={action.busy||!store.item}>Solicitar cotação</Button>
    </form>}
  </Page>;
}
export function Legacy(){
  const state=useRecords('corridas'),mov=useRecords('movimentos');
  return <Page title="Registros anteriores" subtitle="Histórico original preservado para auditoria e conciliação. Nenhuma nova cobrança é executada aqui."><section className="panel"><h2>Corridas antigas · até 100</h2><State state={state}>{state.items.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Entrega</th><th>Status</th><th>Valor histórico</th></tr></thead><tbody>{state.items.map(r=><tr key={r.id}><td>{date(r.criadoEm)}</td><td>{r.entrega}</td><td>{r.status}</td><td>{brl(Math.round(Number(r.valor||0)*100))}</td></tr>)}</tbody></table></div>:<Empty/>}</State></section><section className="panel"><h2>Movimentos antigos · até 100</h2><State state={mov}>{mov.items.length?<div className="table-wrap"><table><thead><tr><th>Data</th><th>Tipo</th><th>Valor histórico</th></tr></thead><tbody>{mov.items.map(r=><tr key={r.id}><td>{date(r.criadoEm)}</td><td>{r.tipo}</td><td>{brl(Math.round(Number(r.valor||0)*100))}</td></tr>)}</tbody></table></div>:<Empty/>}</State></section></Page>
}
