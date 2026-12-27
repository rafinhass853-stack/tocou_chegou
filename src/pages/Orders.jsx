import React,{useState} from 'react';
import {call,brl,date,useAction,useRecords} from '../services';
import {Page,Button,Notice,State,Empty,Metric} from '../components/UI';
import {paymentLabels} from '../menuUtils';
export const orderStatus={novo:'Novo',aceito:'Aceito',preparando:'Preparando',pronto:'Pronto',saiu_para_entrega:'Saiu para entrega',entregue:'Entregue',recusado:'Recusado',cancelado:'Cancelado'};
const next={novo:[['aceito','Aceitar pedido'],['recusado','Recusar']],aceito:[['preparando','Começar preparo'],['cancelado','Cancelar']],preparando:[['pronto','Marcar pronto']],pronto:[['saiu_para_entrega','Saiu para entrega'],['entregue','Entregue / retirado']],saiu_para_entrega:[['entregue','Marcar entregue']]};
export function Orders({access}){
  const admin=access.papel==='adm',state=useRecords('pedidos',admin?'':'estabelecimentoId',admin?'':access.entidadeId,'criadoEm',100),action=useAction(),[filter,setFilter]=useState('');
  const rows=state.items.filter(p=>!filter||p.status===filter);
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
    <section className="panel"><div className="toolbar"><select aria-label="Status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Todos os status</option>{Object.entries(orderStatus).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
    <State state={state}>{rows.length?rows.map(p=><article className="editor-item" key={p.id}>
      <div className="toolbar"><strong>#{p.id.slice(-8)} · {p.cliente?.nome}</strong><span className={'status '+(p.status==='novo'?'amber':p.status==='entregue'?'green':'')}>{orderStatus[p.status]||p.status}</span><small>{date(p.criadoEm)}</small></div>
      <p>{p.cliente?.celular} · {p.tipoEntrega==='retirada'?'Retirada':p.endereco?.completo} · {paymentLabels[p.formaPagamento]||p.formaPagamento}{p.trocoParaCentavos?' · troco para '+brl(p.trocoParaCentavos):''}</p>
      <ul>{(p.itens||[]).map((i,j)=><li key={j}>{i.quantidade}× {i.nome} — {brl(i.subtotalCentavos)}{i.observacao?' · '+i.observacao:''}</li>)}</ul>
      {p.observacoes&&<p>Obs.: {p.observacoes}</p>}
      <p>Produtos {brl(p.subtotalCentavos)} · Entrega {brl(p.taxaEntregaCentavos)} · Taxa do pedido {brl(p.taxaPedidoCentavos)} · <strong>Total {brl(p.totalCentavos)}</strong></p>
      <div className="row-actions">{(next[p.status]||[]).map(([status,label])=><Button key={status} secondary={status!=='aceito'} disabled={action.busy} onClick={()=>move(p,status)}>{label}</Button>)}
      {p.tipoEntrega==='entrega'&&['novo','aceito','preparando'].includes(p.status)&&!p.entregaId&&<Button disabled={action.busy} onClick={()=>chamarMotoboy(p)}>Aceitar e chamar motoboy</Button>}
      {p.entregaId&&<small>Entrega vinculada #{p.entregaId.slice(-8)}</small>}</div>
    </article>):<Empty>Nenhum pedido ainda. Compartilhe o link do cardápio.</Empty>}</State></section>
  </Page>;
}
