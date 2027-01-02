import React,{useEffect,useMemo,useRef,useState} from 'react';
import {call,brl,date,useAction,useRecords,useDoc} from '../services';
import {Page,Button,Notice,State,Empty,Metric,Field} from '../components/UI';
import {maskPhone} from '../credentials';
import {tablesPlanState,tablesPlanLabels} from '../tablesPlan';

export const mesaStatus={livre:'Livre',ocupada:'Ocupada',conta:'Conta pedida'};
export const kitchenStatus={novo:'Novo',preparando:'Preparando',pronto:'Pronto',entregue:'Entregue',cancelado:'Cancelado'};
export const presencialLabels={dinheiro:'Dinheiro (presencial)',cartao_credito_presencial:'Cartão de crédito (maquininha)',cartao_debito_presencial:'Cartão de débito (maquininha)',pix_presencial:'Pix direto na loja (presencial)',vale_presencial:'Vale (presencial)',outro_presencial:'Outro (presencial)'};
const reqId=()=>crypto.randomUUID().replaceAll('-','').slice(0,24);
const statusClass=s=>s==='livre'?'green':s==='conta'?'amber':'red';

export function useTableData(storeId,garcom=false){
  const storeDoc=useDoc('estabelecimentos',garcom?null:storeId||null);
  const [projection,setProjection]=useState(null);
  useEffect(()=>{if(!garcom||!storeId)return;let alive=true;const load=()=>call('obterSalaoGarcom',{}).then(r=>alive&&setProjection(r)).catch(()=>{});load();const i=setInterval(()=>{if(!document.hidden)load()},30000);return()=>{alive=false;clearInterval(i)}},[garcom,storeId]);
  const store=garcom?{item:projection?.store||null,loading:!projection,error:''}:storeDoc;
  const mesas=useRecords('mesas','estabelecimentoId',storeId||'x','criadoEm',200,!!storeId);
  const comandas=useRecords('comandasMesa','estabelecimentoId',storeId||'x','criadoEm',200,!!storeId);
  const pedidos=useRecords('pedidosMesa','estabelecimentoId',storeId||'x','criadoEm',200,!!storeId);
  const draftDoc=useDoc('cardapios',garcom?null:storeId||null);const draft=garcom?{item:projection?{dados:projection.menu}:null}:draftDoc;
  return {store,mesas:{...mesas,items:[...mesas.items].sort((a,b)=>a.numero-b.numero)},comandas,pedidos,menu:garcom?(projection?.menu||null):(draft.item?.dados||null),draft};
}
function insights(comandas,mesas){
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
  const dayOf=c=>c.fechadoEm?.toDate?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(c.fechadoEm.toDate()):'';
  const fechadas=comandas.filter(c=>c.status==='fechada'),hoje=fechadas.filter(c=>dayOf(c)===day);
  const abertas=comandas.filter(c=>['aberta','conta'].includes(c.status));
  const vendas=hoje.reduce((n,c)=>n+(c.totalCentavos||0),0);
  const porGarcom=new Map();
  for(const c of fechadas){const nome=c.garcomNome||'Loja',row=porGarcom.get(nome)||{nome,comandas:0,totalCentavos:0};row.comandas++;row.totalCentavos+=c.totalCentavos||0;porGarcom.set(nome,row)}
  const ativas=mesas.filter(m=>m.ativa!==false),ocupadas=ativas.filter(m=>['ocupada','conta'].includes(m.status)).length;
  return {ativas:ativas.length,ocupadas,livres:Math.max(0,ativas.length-ocupadas),ocupacao:ativas.length?Math.round(ocupadas/ativas.length*100):0,abertas:abertas.length,valorAberto:abertas.reduce((n,c)=>n+(c.totalCentavos||0),0),fechadasHoje:hoje.length,vendas,ticket:hoje.length?Math.round(vendas/hoje.length):0,ranking:[...porGarcom.values()].sort((a,b)=>b.totalCentavos-a.totalCentavos).slice(0,10)};
}

function MenuLaunch({menu,comanda,action}){
  const [search,setSearch]=useState(''),[categoria,setCategoria]=useState(''),[cart,setCart]=useState({}),pendingLaunch=useRef(null);
  const produtos=(menu?.produtos||[]).filter(p=>p.ativo&&!p.esgotado);
  const combos=(menu?.combos||[]).filter(c=>c.ativo);
  const categorias=[...new Set(produtos.map(p=>p.categoria).filter(Boolean))];
  const visible=produtos.filter(p=>(!categoria||p.categoria===categoria)&&(!search||(p.nome+' '+p.categoria+' '+(p.descricao||'')).toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))));
  const keyOf=(tipo,id)=>tipo+':'+id;
  const setQty=(tipo,item,qty)=>setCart(old=>{const next={...old},key=keyOf(tipo,item.id);if(qty<=0)delete next[key];else next[key]={tipo,id:item.id,nome:item.nome,precoCentavos:item.precoCentavos,quantidade:qty,adicionais:old[key]?.adicionais||[],observacao:old[key]?.observacao||''};return next});
  const rows=Object.values(cart);
  const estimated=rows.reduce((n,r)=>n+r.quantidade*(r.precoCentavos+(r.adicionais||[]).reduce((s,a)=>s+(a.precoCentavos||0),0)),0);
  if(!menu)return <Empty>Cardápio não encontrado. Cadastre/publique o cardápio da loja para lançar itens na mesa.</Empty>;
  return <section className="panel" aria-label="Lançar itens na comanda">
    <h3>Lançar itens — Mesa {comanda.mesaNumero}</h3>
    <div className="toolbar"><input type="search" aria-label="Buscar no cardápio" placeholder="Buscar produto…" value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="Categoria" value={categoria} onChange={e=>setCategoria(e.target.value)}><option value="">Todas as categorias</option>{categorias.map(c=><option key={c} value={c}>{c}</option>)}</select></div>
    <div className="mesa-menu-grid">{visible.map(p=>{const row=cart[keyOf('produto',p.id)];return <article className="mesa-menu-item" key={p.id}>
      <strong>{p.nome}</strong><small>{p.categoria}{p.descricao?' · '+p.descricao:''}</small><span>{brl(p.precoCentavos)}</span>
      <div className="qty-controls" aria-label={'Quantidade de '+p.nome}><button type="button" aria-label={"Diminuir "+p.nome} onClick={()=>setQty('produto',p,(row?.quantidade||0)-1)}>−</button><strong>{row?.quantidade||0}</strong><button type="button" aria-label={"Aumentar "+p.nome} onClick={()=>setQty('produto',p,(row?.quantidade||0)+1)}>+</button></div>
      {row&&(p.adicionais||[]).filter(a=>a.ativo!==false).map(a=><label className="check" key={a.id}><input type="checkbox" checked={row.adicionais.some(x=>x.id===a.id)} onChange={e=>setCart(old=>({...old,[keyOf('produto',p.id)]:{...row,adicionais:e.target.checked?[...row.adicionais,a]:row.adicionais.filter(x=>x.id!==a.id)}}))}/> {a.nome} (+{brl(a.precoCentavos)})</label>)}
      {row&&<input aria-label={'Observação de '+p.nome} placeholder="Observação (ex.: sem cebola)" value={row.observacao} onChange={e=>setCart(old=>({...old,[keyOf('produto',p.id)]:{...row,observacao:e.target.value}}))}/>}
    </article>})}
    {combos.filter(c=>!search||c.nome.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).map(c=>{const row=cart[keyOf('combo',c.id)];return <article className="mesa-menu-item" key={c.id}><strong>{c.nome}</strong><small>Combo{c.descricao?' · '+c.descricao:''}</small><span>{brl(c.precoCentavos)}</span>
      <div className="qty-controls" aria-label={'Quantidade de '+c.nome}><button type="button" aria-label={"Diminuir "+c.nome} onClick={()=>setQty('combo',c,(row?.quantidade||0)-1)}>−</button><strong>{row?.quantidade||0}</strong><button type="button" aria-label={"Aumentar "+c.nome} onClick={()=>setQty('combo',c,(row?.quantidade||0)+1)}>+</button></div>
      {row&&<input aria-label={'Observação de '+c.nome} placeholder="Observação do combo" value={row.observacao} onChange={e=>setCart(old=>({...old,[keyOf('combo',c.id)]:{...row,observacao:e.target.value}}))}/>}
    </article>})}</div>
    {!visible.length&&!combos.length&&<Empty>Nenhum item ativo no cardápio para lançar.</Empty>}
    <div className="toolbar"><strong>{rows.length?rows.reduce((n,r)=>n+r.quantidade,0)+' item(ns) · estimativa '+brl(estimated):'Selecione os itens'}</strong>
    <Button disabled={action.busy||!rows.length} onClick={()=>action.run(async()=>{const itens=rows.map(r=>({tipo:r.tipo,id:r.id,quantidade:r.quantidade,adicionais:r.adicionais.map(a=>a.id),observacao:r.observacao})),assinatura=comanda.id+JSON.stringify(itens);if(pendingLaunch.current?.assinatura!==assinatura)pendingLaunch.current={assinatura,requestId:reqId()};await call('lancarItensMesa',{comandaId:comanda.id,requestId:pendingLaunch.current.requestId,itens});pendingLaunch.current=null;setCart({})},'Itens lançados na comanda e enviados para a cozinha.')}>Lançar na comanda</Button></div>
    <small>Preço final é recalculado no servidor pelo cardápio, com promoções e adicionais.</small>
  </section>;
}

function ComandaPanel({comanda,menu,pedidos,action,canManage,config}){
  const [forma,setForma]=useState('pix_presencial'),[taxa,setTaxa]=useState(null),[pessoas,setPessoas]=useState(''),[motivo,setMotivo]=useState('');
  if(!comanda)return null;
  const aplicarTaxa=taxa==null?comanda.taxaServicoAplicada!==false:taxa;
  const launches=pedidos.filter(p=>p.comandaId===comanda.id);
  return <section className="panel" aria-label={'Comanda da mesa '+comanda.mesaNumero}>
    <div className="toolbar"><div><h2>Mesa {comanda.mesaNumero}{comanda.mesaNome?' · '+comanda.mesaNome:''}</h2><small>Comanda #{comanda.id.slice(-8)} · {comanda.garcomNome||'Loja'} · aberta {date(comanda.criadoEm)}{comanda.clienteNome?' · '+comanda.clienteNome:''}{comanda.pessoas?' · '+comanda.pessoas+' pessoa(s)':''}</small></div>
    <span className={'status '+statusClass(comanda.status==='conta'?'conta':'ocupada')}>{comanda.status==='conta'?'Conta pedida':'Aberta'}</span></div>
    {(comanda.itens||[]).length?<div className="table-wrap"><table><thead><tr><th>Item</th><th>Status</th><th>Valor</th></tr></thead><tbody>
      {comanda.itens.map((i,j)=><tr key={j}><td>{i.quantidade}× {i.nome}{(i.adicionais||[]).length?' + '+i.adicionais.map(a=>a.nome).join(', '):''}{i.observacao?' ('+i.observacao+')':''}<small>{i.garcomNome||''}</small></td><td>{kitchenStatus[i.status]||i.status}</td><td>{i.status==='cancelado'?'—':brl(i.subtotalCentavos)}</td></tr>)}
    </tbody></table></div>:<Empty>Comanda aberta, nenhum item lançado ainda.</Empty>}
    <p>Subtotal <strong>{brl(comanda.subtotalCentavos)}</strong> · Taxa de serviço {comanda.taxaServicoPercentual||0}% <strong>{brl(comanda.taxaServicoCentavos)}</strong> · Total <strong>{brl(comanda.totalCentavos)}</strong></p>
    {launches.some(p=>p.status==='pronto')&&<div className="row-actions">{launches.filter(p=>p.status==='pronto').map(p=><Button key={p.id} secondary disabled={action.busy} onClick={()=>action.run(()=>call('atualizarPedidoMesa',{id:p.id,status:'entregue'}),'Pedido marcado como entregue na mesa.')}>Entreguei o pedido das {date(p.criadoEm)}</Button>)}</div>}
    {comanda.status==='aberta'&&<MenuLaunch menu={menu} comanda={comanda} action={action}/>}
    <div className="row-actions">
      {comanda.status==='aberta'&&<Button secondary disabled={action.busy} onClick={()=>action.run(()=>call('pedirContaMesa',{comandaId:comanda.id}),'Conta pedida. A loja fecha o pagamento no painel.')}>Pedir a conta</Button>}
    </div>
    {canManage&&<section className="panel" aria-label="Fechar conta">
      <h3>Fechar conta — pagamento presencial</h3>
      <p className="muted">Registro do que foi pago no salão. Não gera cobrança Mercado Pago nem taxa da plataforma; pedido delivery continua só Mercado Pago online.</p>
      <div className="form-grid">
        <Field label="Como pagou no salão"><select value={forma} onChange={e=>setForma(e.target.value)}>{Object.entries(presencialLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Pessoas (opcional)"><input type="number" min="1" max="100" value={pessoas} onChange={e=>setPessoas(e.target.value)}/></Field>
        <label className="check"><input type="checkbox" checked={aplicarTaxa} onChange={e=>setTaxa(e.target.checked)}/> Aplicar taxa de serviço de {config?.taxaServicoPercentual??10}%</label>
      </div>
      <Button disabled={action.busy} onClick={()=>action.run(()=>call('fecharComandaMesa',{comandaId:comanda.id,formaPagamentoPresencial:forma,aplicarTaxaServico:aplicarTaxa,...(pessoas?{pessoas:Number(pessoas)}:{})}),'Conta fechada e mesa liberada.')}>Fechar conta e liberar mesa</Button>
      <Field label="Motivo para cancelar a comanda"><input value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Ex.: cliente desistiu"/></Field>
      <Button danger disabled={action.busy||motivo.trim().length<3} onClick={()=>action.run(()=>call('cancelarComandaMesa',{comandaId:comanda.id,motivo}),'Comanda cancelada e mesa liberada.')}>Cancelar comanda</Button>
    </section>}
  </section>;
}

export function FloorTables({storeId,canManage=false,garcom=false}){
  const data=useTableData(storeId,garcom),action=useAction();
  const [selected,setSelected]=useState(null),[pessoas,setPessoas]=useState(''),[clienteNome,setClienteNome]=useState(''),pendingOpen=useRef(null);
  const plano=tablesPlanState(data.store.item?.planoMesas||{});
  if(data.store.item&&!plano.ativo)return <section className="panel" role="alert"><h2>Gestão de mesas — plano de {brl(9990)}/mês</h2><p>Este módulo não está ativo para a loja ({tablesPlanLabels[plano.status].toLowerCase()}{plano.vencimentoMs?' · venceu em '+date({toDate:()=>new Date(plano.vencimentoMs)}):''}). Mesas e garçom ficam bloqueados até a administração ativar; delivery e cardápio seguem normais.</p></section>;
  const mesas=data.mesas.items.filter(m=>m.ativa!==false);
  const mesa=mesas.find(m=>m.id===selected)||null;
  const comanda=mesa?.comandaAtualId?data.comandas.items.find(c=>c.id===mesa.comandaAtualId):null;
  const config=data.store.item?.mesasConfig||{ativa:true,taxaServicoPercentual:10,taxaServicoPadrao:true};
  return <><Notice message={action.message}/>{(data.comandas.truncated||data.pedidos.truncated||data.mesas.truncated)&&<p className="notice">Janela de 200 registros cheia: comandas/pedidos antigos podem não aparecer aqui.</p>}
    {config.ativa===false&&<div className="notice error" role="alert">Gestão de mesas desativada para esta loja. {canManage?'Ative em Configuração.':'Peça para a loja ativar.'}</div>}
    <State state={data.mesas}>{!mesas.length?<Empty>Nenhuma mesa cadastrada. {canManage?'Cadastre em Mesas e configuração.':'Peça para a loja cadastrar as mesas.'}</Empty>:
    <div className="mesa-grid" aria-label="Mesas do salão">{mesas.map(m=>{const c=data.comandas.items.find(x=>x.id===m.comandaAtualId);return <button type="button" key={m.id} className={'mesa-card '+(selected===m.id?'selected':'')} aria-pressed={selected===m.id} onClick={()=>{setSelected(m.id);setPessoas('');setClienteNome('');pendingOpen.current=null}}>
      <strong>Mesa {m.numero}</strong>{m.nome&&<span>{m.nome}</span>}<span className={'status '+statusClass(m.status)}>{mesaStatus[m.status]||m.status}</span>
      <small>{m.capacidade||4} lugares{c?' · '+brl(c.totalCentavos)+' · '+(c.garcomNome||'Loja'):''}</small></button>})}</div>}</State>
    {mesa&&!comanda&&<section className="panel"><h2>Abrir comanda — Mesa {mesa.numero}</h2>
      <div className="form-grid"><Field label="Pessoas (opcional)"><input type="number" min="1" max="100" value={pessoas} onChange={e=>setPessoas(e.target.value)}/></Field>
      <Field label="Nome do cliente (opcional)"><input value={clienteNome} onChange={e=>setClienteNome(e.target.value)}/></Field></div>
      <Button disabled={action.busy||config.ativa===false} onClick={()=>action.run(async()=>{const assinatura=mesa.id+pessoas+clienteNome;if(pendingOpen.current?.assinatura!==assinatura)pendingOpen.current={assinatura,requestId:reqId()};const r=await call('abrirComandaMesa',{mesaId:mesa.id,requestId:pendingOpen.current.requestId,...(pessoas?{pessoas:Number(pessoas)}:{}),clienteNome});pendingOpen.current=null;setPessoas('');setClienteNome('');return r},'Comanda aberta. Lance os itens pelo cardápio.')}>Abrir comanda</Button></section>}
    <ComandaPanel key={comanda?.id||'sem-comanda'} comanda={comanda} menu={data.menu} pedidos={data.pedidos.items} action={action} canManage={canManage} config={config}/>
  </>;
}

function Kitchen({storeId}){
  const data=useTableData(storeId),action=useAction(),[cancel,setCancel]=useState(null),[motivo,setMotivo]=useState('');
  const cols=[['novo','Novos'],['preparando','Preparando'],['pronto','Prontos']];
  const next={novo:[['preparando','Começar preparo'],['pronto','Marcar pronto']],preparando:[['pronto','Marcar pronto']],pronto:[['entregue','Entregue na mesa']]};
  return <><Notice message={action.message}/>{data.pedidos.truncated&&<p className="notice">Janela de 200 pedidos cheia: pedidos antigos podem não aparecer na cozinha.</p>}<div className="orders-kanban">{cols.map(([status,label])=>{const rows=data.pedidos.items.filter(p=>p.status===status).sort((a,b)=>(a.criadoEm?.toMillis?.()||0)-(b.criadoEm?.toMillis?.()||0));
    return <section className="order-column" key={status}><div className="order-column-head"><h2>{label}</h2><span>{rows.length}</span></div>
    {rows.length?rows.map(p=><article className="order-card" key={p.id}><div className="order-card-head"><div><strong>Mesa {p.mesaNumero}</strong><small>{p.garcomNome||'Loja'} · {date(p.criadoEm)}</small></div><span className="status amber">{kitchenStatus[p.status]}</span></div>
      <ul className="order-items">{(p.itens||[]).map((i,j)=><li key={j}>{i.quantidade}× {i.nome}{(i.adicionais||[]).length?' + '+i.adicionais.map(a=>a.nome).join(', '):''}{i.observacao?' ('+i.observacao+')':''}</li>)}</ul>
      {p.observacao&&<p className="muted"><strong>Obs.:</strong> {p.observacao}</p>}
      <div className="row-actions">{(next[p.status]||[]).map(([s,l])=><Button key={s} secondary={s!=='pronto'} disabled={action.busy} onClick={()=>action.run(()=>call('atualizarPedidoMesa',{id:p.id,status:s}),'Pedido da mesa atualizado.')}>{l}</Button>)}
      {['novo','preparando'].includes(p.status)&&<Button danger disabled={action.busy} onClick={()=>setCancel(cancel===p.id?null:p.id)}>Cancelar lançamento</Button>}</div>
      {cancel===p.id&&<><Field label="Motivo do cancelamento"><input value={motivo} onChange={e=>setMotivo(e.target.value)} placeholder="Ex.: cliente desistiu do item"/></Field>
      <Button danger disabled={action.busy||motivo.trim().length<3} onClick={()=>action.run(async()=>{await call('cancelarLancamentoMesa',{id:p.id,motivo});setCancel(null);setMotivo('')},'Lançamento cancelado e comanda recalculada.')}>Confirmar cancelamento</Button></>}
    </article>):<p className="empty compact-empty">Nenhum pedido</p>}</section>})}</div></>;
}

function Waiters({storeId}){
  const garcons=useRecords('garcons','estabelecimentoId',storeId||'x','criadoEm',100,!!storeId),action=useAction();
  const [novo,setNovo]=useState({nome:'',celular:'',email:'',senha:''}),[edit,setEdit]=useState(null);
  return <section className="panel"><h2>Garçons</h2><p className="muted">Cada garçom entra em <strong>tocouchegou.web.app/garcom</strong> no tablet ou celular, só com telefone + senha, vinculado a esta loja. Ele vê as mesas, abre comanda e lança itens; não fecha conta nem vê o financeiro.</p>
    <Notice message={action.message}/>
    <State state={garcons}>{garcons.items.length?garcons.items.map(g=><div key={g.id}><div className="toolbar"><span><strong>{g.nome}</strong> · {maskPhone(g.celularNorm||g.celular)}{g.email?' · '+g.email:''} · {g.ativo===false?'suspenso':'ativo'}</span>
      <span className="row-actions"><Button secondary disabled={action.busy} onClick={()=>setEdit(edit?.id===g.id?null:{id:g.id,nome:g.nome||'',celular:maskPhone(g.celularNorm||g.celular),email:g.email||'',senha:''})}>{edit?.id===g.id?'Fechar edição':'Editar'}</Button>
      <Button secondary disabled={action.busy} onClick={()=>action.run(()=>call('alterarGarcom',{id:g.id,ativo:g.ativo===false}),'Garçom atualizado.')}>{g.ativo===false?'Reativar':'Suspender'}</Button></span></div>
      {edit?.id===g.id&&<><div className="form-grid">{[['nome','Nome completo','text'],['celular','Telefone (login)','tel'],['email','E-mail de contato (opcional)','email'],['senha','Nova senha (opcional, 10+ caracteres)','password']].map(([k,label,type])=><Field key={k} label={label}><input type={type} value={edit[k]} autoComplete={k==='senha'?'new-password':undefined} onChange={e=>setEdit({...edit,[k]:k==='celular'?maskPhone(e.target.value):e.target.value})}/></Field>)}</div>
      <Button disabled={action.busy} onClick={()=>action.run(async()=>{const {id,senha,...dados}=edit;await call('alterarGarcom',{id,dados,...(senha?{senha}:{})});setEdit(null)},'Garçom atualizado.')}>Salvar garçom</Button></>}
    </div>):<Empty>Nenhum garçom cadastrado.</Empty>}</State>
    <h3>Cadastrar garçom</h3><div className="form-grid">{[['nome','Nome completo','text'],['celular','Telefone (login no tablet/celular)','tel'],['email','E-mail de contato (opcional)','email'],['senha','Senha (10+ caracteres)','password']].map(([k,label,type])=><Field key={k} label={label} required={k!=='email'}><input type={type} value={novo[k]} autoComplete={k==='senha'?'new-password':undefined} onChange={e=>setNovo({...novo,[k]:k==='celular'?maskPhone(e.target.value):e.target.value})}/></Field>)}</div>
    <Button disabled={action.busy} onClick={()=>action.run(async()=>{await call('cadastrarGarcom',novo);setNovo({nome:'',celular:'',email:'',senha:''})},'Garçom cadastrado. Ele entra em /garcom com o telefone e a senha definidos.')}>Cadastrar garçom</Button>
  </section>;
}

function Manager({storeId}){
  const data=useTableData(storeId),ins=useMemo(()=>insights(data.comandas.items,data.mesas.items),[data.comandas.items,data.mesas.items]);
  const history=data.comandas.items.filter(c=>['fechada','cancelada'].includes(c.status));
  return <><div className="metrics">
    <Metric label="Ocupação agora" value={ins.ocupacao+'%'} detail={ins.ocupadas+' de '+ins.ativas+' mesas'}/>
    <Metric label="Comandas abertas" value={ins.abertas} detail={brl(ins.valorAberto)+' em aberto'}/>
    <Metric label="Vendas de mesa hoje" value={brl(ins.vendas)} detail={ins.fechadasHoje+' conta(s) fechada(s)'}/>
    <Metric label="Ticket médio hoje" value={brl(ins.ticket)}/>
    <Metric label="Mesas livres" value={ins.livres}/>
  </div>
  <section className="panel"><h2>Ranking de garçons</h2><small>Últimas 200 comandas carregadas, só contas fechadas.</small>
    {ins.ranking.length?<ol>{ins.ranking.map(r=><li key={r.nome}><strong>{r.nome}</strong> · {r.comandas} comanda(s) · {brl(r.totalCentavos)}</li>)}</ol>:<Empty>Nenhuma conta de mesa fechada ainda.</Empty>}</section>
  <section className="panel"><h2>Histórico de comandas</h2>
    {history.length?<div className="table-wrap"><table><thead><tr><th>Mesa</th><th>Garçom</th><th>Fechamento</th><th>Pagamento presencial</th><th>Total</th><th>Status</th></tr></thead><tbody>
      {history.map(c=><tr key={c.id}><td>Mesa {c.mesaNumero}</td><td>{c.garcomNome||'Loja'}</td><td>{date(c.fechadoEm||c.atualizadoEm)}</td><td>{presencialLabels[c.pagamentoPresencial?.forma]||'—'}</td><td>{brl(c.totalCentavos)}</td><td>{c.status==='fechada'?'Fechada':'Cancelada'}</td></tr>)}
    </tbody></table></div>:<Empty>Nenhuma comanda encerrada ainda.</Empty>}</section></>;
}

function TablesConfig({storeId}){
  const data=useTableData(storeId),action=useAction();
  const cfg=data.store.item?.mesasConfig||{};
  const [config,setConfig]=useState(null),[mesa,setMesa]=useState({numero:'',nome:'',capacidade:4});
  const current=config||{ativa:cfg.ativa!==false,taxaServicoPercentual:cfg.taxaServicoPercentual??10,taxaServicoPadrao:cfg.taxaServicoPadrao!==false};
  return <><section className="panel form"><h2>Configuração do salão</h2><Notice message={action.message}/>
    <div className="form-grid"><Field label="Taxa de serviço (%)"><input type="number" min="0" max="30" step=".5" value={current.taxaServicoPercentual} onChange={e=>setConfig({...current,taxaServicoPercentual:e.target.value})}/></Field>
    <label className="check"><input type="checkbox" checked={current.ativa} onChange={e=>setConfig({...current,ativa:e.target.checked})}/> Gestão de mesas ativa</label>
    <label className="check"><input type="checkbox" checked={current.taxaServicoPadrao} onChange={e=>setConfig({...current,taxaServicoPadrao:e.target.checked})}/> Aplicar taxa de serviço por padrão (a loja pode tirar ao fechar)</label></div>
    <Button disabled={action.busy} onClick={()=>action.run(()=>call('salvarConfigMesas',{ativa:current.ativa,taxaServicoPercentual:Number(current.taxaServicoPercentual),taxaServicoPadrao:current.taxaServicoPadrao}),'Configuração das mesas salva.')}>Salvar configuração</Button></section>
  <section className="panel form"><h2>Mesas</h2>
    <div className="form-grid"><Field label="Número da mesa" required><input type="number" min="1" max="999" value={mesa.numero} onChange={e=>setMesa({...mesa,numero:e.target.value})}/></Field>
    <Field label="Nome/área (opcional)"><input value={mesa.nome} placeholder="Ex.: Varanda" onChange={e=>setMesa({...mesa,nome:e.target.value})}/></Field>
    <Field label="Capacidade (lugares)"><input type="number" min="1" max="50" value={mesa.capacidade} onChange={e=>setMesa({...mesa,capacidade:e.target.value})}/></Field></div>
    <Button disabled={action.busy} onClick={()=>action.run(async()=>{await call('salvarMesa',{numero:Number(mesa.numero),nome:mesa.nome,capacidade:Number(mesa.capacidade),ativa:true});setMesa({numero:'',nome:'',capacidade:4})},'Mesa salva.')}>Salvar mesa</Button>
    <State state={data.mesas}>{data.mesas.items.length?data.mesas.items.map(m=><div className="toolbar" key={m.id}><span><strong>Mesa {m.numero}</strong>{m.nome?' · '+m.nome:''} · {m.capacidade||4} lugares · {m.ativa===false?'desativada':mesaStatus[m.status]||m.status}</span>
      <span className="row-actions"><Button secondary disabled={action.busy} onClick={()=>setMesa({numero:m.numero,nome:m.nome||'',capacidade:m.capacidade||4})}>Editar</Button>
      <Button secondary disabled={action.busy||!!m.comandaAtualId} onClick={()=>action.run(()=>call('salvarMesa',{numero:m.numero,nome:m.nome||'',capacidade:m.capacidade||4,ativa:m.ativa===false}),'Mesa atualizada.')}>{m.ativa===false?'Reativar':'Desativar'}</Button></span></div>):<Empty>Nenhuma mesa cadastrada.</Empty>}</State>
  </section></>;
}

export function Mesas({access}){
  const storeId=access.entidadeId,[tab,setTab]=useState('salao'),store=useDoc('estabelecimentos',storeId),action=useAction();
  const plano=tablesPlanState(store.item?.planoMesas||{});
  const tabs=[['salao','Salão e comandas'],['cozinha','Cozinha'],['gerencial','Painel gerencial'],['garcons','Garçons'],['config','Mesas e configuração']];
  const planoPanel=<section className="panel" aria-label="Plano da gestão de mesas"><div className="toolbar"><div><h2>Plano gestão de mesas — {brl(9990)}/mês fixo</h2><p className="muted">Mesas e garçons ilimitados, sem taxa por comanda. Status: <strong>{tablesPlanLabels[plano.status]}</strong>{plano.vencimentoMs?' · '+(plano.ativo?'vence em ':'venceu em ')+date({toDate:()=>new Date(plano.vencimentoMs)}):''}. Cobrança mensal registrada na cobrança da plataforma, baixa manual da administração — sem pagamento automático.</p></div>
    {access.admViewing&&<span className="row-actions"><Button disabled={action.busy} onClick={()=>action.run(()=>call('alterarPlanoMesas',{estabelecimentoId:storeId,acao:'ativar',dias:30}),'Plano de mesas ativado por 30 dias e mensalidade de '+brl(9990)+' registrada.')}>Ativar 30 dias</Button><Button secondary disabled={action.busy} onClick={()=>action.run(()=>call('alterarPlanoMesas',{estabelecimentoId:storeId,acao:'trial',dias:30}),'Trial de mesas ativado por 30 dias, sem cobrança.')}>Trial 30 dias</Button>{plano.ativo&&<Button secondary disabled={action.busy} onClick={()=>{if(window.confirm('Desativar o plano de mesas desta loja?'))action.run(()=>call('alterarPlanoMesas',{estabelecimentoId:storeId,acao:'desativar'}),'Plano de mesas desativado.')}}>Desativar</Button>}</span>}</div>
    <Notice message={action.message}/></section>;
  if(store.loading)return <Page title="Gestão de mesas"><p>Carregando…</p></Page>;
  if(!plano.ativo)return <Page title="Gestão de mesas" subtitle="Salão presencial com garçom pelo tablet/celular, cozinha e painel gerencial.">{planoPanel}<section className="panel"><h2>Como funciona</h2><p>Por <strong>{brl(9990)}/mês fixo</strong> a loja libera mesas, comandas pelo número da mesa, garçom no tablet/celular, cozinha e painel gerencial. Sem taxa por comanda e sem bloquear delivery/cardápio. {access.admViewing?'Ative acima para liberar esta loja.':'Fale com a administração para ativar.'}</p></section></Page>;
  return <Page title="Gestão de mesas" subtitle="Salão presencial: garçom lança pelo número da mesa, cozinha acompanha e a loja fecha a conta. Pagamento da mesa é presencial e só registrado — delivery continua só Mercado Pago online.">
    {planoPanel}
    <nav className="toolbar" aria-label="Gestão de mesas">{tabs.map(([k,label])=><Button key={k} secondary={tab!==k} aria-pressed={tab===k} onClick={()=>setTab(k)}>{label}</Button>)}</nav>
    {tab==='salao'&&<FloorTables storeId={storeId} canManage/>}
    {tab==='cozinha'&&<Kitchen storeId={storeId}/>}
    {tab==='gerencial'&&<Manager storeId={storeId}/>}
    {tab==='garcons'&&<Waiters storeId={storeId}/>}
    {tab==='config'&&<TablesConfig storeId={storeId}/>}
  </Page>;
}
