import React,{useState} from 'react';
import {call,brl,date,useAction,useRecords,useDoc} from '../services';
import {Page,Button,Notice,State,Empty,Metric,Field} from '../components/UI';
import {paymentLabels} from '../menuUtils';
export const orderStatus={novo:'Novo',aceito:'Aceito',preparando:'Preparando',pronto:'Pronto',saiu_para_entrega:'Saiu para entrega',entregue:'Entregue',recusado:'Recusado',cancelado:'Cancelado'};
const next={novo:[['aceito','Aceitar pedido'],['recusado','Recusar']],aceito:[['preparando','Começar preparo'],['cancelado','Cancelar']],preparando:[['pronto','Marcar pronto']],pronto:[['saiu_para_entrega','Saiu para entrega'],['entregue','Entregue / retirado']],saiu_para_entrega:[['entregue','Marcar entregue']]};
export function Orders({access}){
  const admin=access.papel==='adm',state=useRecords('pedidos',admin?'':'estabelecimentoId',admin?'':access.entidadeId,'criadoEm',100),action=useAction(),[filter,setFilter]=useState('');
  const rows=state.items.filter(p=>!filter||p.status===filter);
  const storeId=access.entidadeId,proprios=useRecords('motoboysProprios',storeId?'estabelecimentoId':'__none__',storeId||'x','criadoEm',100),store=useDoc('estabelecimentos',storeId||'__none__');
  const [selProprio,setSelProprio]=useState({}),[cfg,setCfg]=useState(null),[novo,setNovo]=useState({nome:'',email:'',celular:'',placa:'',senha:''});
  const entregaCfg=cfg||{ativa:store.item?.entregaPropria?.ativa===true,taxa:(store.item?.entregaPropria?.taxaCentavos??500)/100};
  const atribuirProprio=p=>action.run(async()=>{if(p.status==='novo')await call('atualizarPedido',{id:p.id,status:'aceito',...(admin?{estabelecimentoId:p.estabelecimentoId}:{})});await call('atribuirMotoboyProprio',{pedidoId:p.id,motoboyProprioId:selProprio[p.id]||proprios.items.find(m=>m.ativo!==false)?.id,...(admin?{estabelecimentoId:p.estabelecimentoId}:{})})},'Motoboy próprio atribuído (sem valor na tela dele).');
  const move=(p,status)=>action.run(()=>call('atualizarPedido',{id:p.id,status}),'Pedido atualizado.');
  const chamarMotoboy=async p=>{
    const r=await action.run(async()=>{
      if(p.status==='novo')await call('atualizarPedido',{id:p.id,status:'aceito'});
      const entrega=await call('solicitarEntrega',{pedidoId:p.id,requestId:crypto.randomUUID(),destinos:[p.endereco.completo],detalhesDestinos:[{numero:p.endereco.numero||'',complemento:p.endereco.complemento||''}],volumesPorDestino:[{quantidade:1,descricao:'Pedido #'+p.id.slice(-8)+' · '+p.cliente.nome}],observacoes:'Pedido do cardápio · '+p.cliente.nome+' · '+p.cliente.celular});
      if(entrega.status==='cotada')await call('confirmarEntrega',{id:entrega.id});
      await call('atualizarPedido',{id:p.id,status:'preparando',entregaId:entrega.id});
      return entrega;
    },'Motoboy chamado para o pedido.');
    return r;
  };
  return <Page title="Pedidos" subtitle="Pedidos do cardápio público. Pagamento direto ao restaurante; aceite e chame o motoboy.">
    <Notice message={action.message}/>
    <div className="metrics"><Metric label="Novos" value={state.items.filter(p=>p.status==='novo').length}/><Metric label="Em andamento" value={state.items.filter(p=>['aceito','preparando','pronto','saiu_para_entrega'].includes(p.status)).length}/><Metric label="Entregues (carregados)" value={state.items.filter(p=>p.status==='entregue').length}/></div>
    {storeId&&<section className="panel form"><h2>Entrega própria</h2><p className="muted">Sua taxa de entrega + R$ 1,00 da plataforma (além da taxa do pedido). O cliente vê um total único. Seu motoboy usa o app só para rastreio/status, sem valor na tela — o combinado com ele é entre vocês. Ao aceitar cada pedido, escolha motoboy da plataforma ou o seu.</p>
      <div className="form-grid"><Field label="Minha taxa de entrega (R$)"><input type="number" min="0" step=".01" value={entregaCfg.taxa} onChange={e=>setCfg({...entregaCfg,taxa:e.target.value})}/></Field>
      <label className="check"><input type="checkbox" checked={entregaCfg.ativa} onChange={e=>setCfg({...entregaCfg,ativa:e.target.checked})}/> Cobrar minha taxa nos pedidos do cardápio</label></div>
      <Button disabled={action.busy} onClick={()=>action.run(()=>call('salvarEntregaPropria',{ativa:entregaCfg.ativa,taxaCentavos:Math.round(Number(entregaCfg.taxa)*100),...(admin?{estabelecimentoId:storeId}:{})}),'Entrega própria salva.')}>Salvar entrega própria</Button>
      <h3>Meus motoboys</h3>{proprios.items.length?proprios.items.map(m=><div className="toolbar" key={m.id}><span>{m.nome} · {m.celular}{m.placa?' · '+m.placa:''} · {m.ativo===false?'suspenso':'ativo'}{m.entregaAtualId?' · em entrega':''}</span><Button secondary disabled={action.busy} onClick={()=>action.run(()=>call('alterarMotoboyProprio',{id:m.id,ativo:m.ativo===false,...(admin?{estabelecimentoId:storeId}:{})}),'Motoboy atualizado.')}>{m.ativo===false?'Reativar':'Suspender'}</Button></div>):<Empty>Nenhum motoboy próprio cadastrado.</Empty>}
      <div className="form-grid">{[['nome','Nome completo'],['email','E-mail (login no app)'],['celular','Celular'],['placa','Placa (opcional)'],['senha','Senha do app (10+ caracteres)']].map(([k,label])=><Field key={k} label={label}><input type={k==='senha'?'password':'text'} value={novo[k]} onChange={e=>setNovo({...novo,[k]:e.target.value})}/></Field>)}</div>
      <Button disabled={action.busy} onClick={()=>action.run(async()=>{await call('cadastrarMotoboyProprio',{...novo,...(admin?{estabelecimentoId:storeId}:{})});setNovo({nome:'',email:'',celular:'',placa:'',senha:''})},'Motoboy próprio cadastrado. Ele entra no app com e-mail e senha.')}>Cadastrar motoboy próprio</Button></section>}
    <section className="panel"><div className="toolbar"><select aria-label="Status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Todos os status</option>{Object.entries(orderStatus).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
    <State state={state}>{rows.length?rows.map(p=><article className="editor-item" key={p.id}>
      <div className="toolbar"><strong>#{p.id.slice(-8)} · {p.cliente?.nome}</strong><span className={'status '+(p.status==='novo'?'amber':p.status==='entregue'?'green':'')}>{orderStatus[p.status]||p.status}</span><small>{date(p.criadoEm)}</small></div>
      <p>{p.cliente?.celular} · {p.tipoEntrega==='retirada'?'Retirada':p.endereco?.completo} · {paymentLabels[p.formaPagamento]||p.formaPagamento}{p.trocoParaCentavos?' · troco para '+brl(p.trocoParaCentavos):''}</p>
      <ul>{(p.itens||[]).map((i,j)=><li key={j}>{i.quantidade}× {i.nome} — {brl(i.subtotalCentavos)}{i.observacao?' · '+i.observacao:''}</li>)}</ul>
      {p.observacoes&&<p>Obs.: {p.observacoes}</p>}
      <p>Produtos {brl(p.subtotalCentavos)} · Entrega {brl(p.taxaEntregaCentavos)} · Taxa do pedido {brl(p.taxaPedidoCentavos)} · <strong>Total {brl(p.totalCentavos)}</strong></p>
      <div className="row-actions">{(next[p.status]||[]).map(([status,label])=><Button key={status} secondary={status!=='aceito'} disabled={action.busy} onClick={()=>move(p,status)}>{label}</Button>)}
      {p.tipoEntrega==='entrega'&&['novo','aceito','preparando'].includes(p.status)&&!p.entregaId&&<><Button disabled={action.busy} onClick={()=>chamarMotoboy(p)}>Aceitar e chamar motoboy da plataforma</Button>
      {proprios.items.some(m=>m.ativo!==false)&&<><select aria-label="Motoboy próprio" value={selProprio[p.id]||proprios.items.find(m=>m.ativo!==false)?.id||''} onChange={e=>setSelProprio({...selProprio,[p.id]:e.target.value})}>{proprios.items.filter(m=>m.ativo!==false).map(m=><option key={m.id} value={m.id}>{m.nome}{m.entregaAtualId?' (em entrega)':''}</option>)}</select><Button secondary disabled={action.busy} onClick={()=>atribuirProprio(p)}>Entrega própria</Button></>}</>}
      {p.modoEntrega==='propria'&&<small>Entrega cobrada pela taxa da loja + R$ 1 plataforma</small>}
      {p.entregaId&&<small>Entrega vinculada #{p.entregaId.slice(-8)}</small>}</div>
    </article>):<Empty>Nenhum pedido ainda. Compartilhe o link do cardápio.</Empty>}</State></section>
  </Page>;
}
