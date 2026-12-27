import React,{useState} from 'react';
import {call,useRecords,brl,date,useAction} from '../services';
import {Page,Notice,Field,Button,Empty,State} from '../components/UI';

// Cupons: quem cria define o escopo. Loja cria só cupom dela; ADM cria da plataforma (todas) ou de uma loja.
export function Cupons({access}){
  const admin=access.papel==='adm';
  const cupons=useRecords('cupons',admin?'':'estabelecimentoId',admin?'':access.entidadeId,'criadoEm',100);
  const avaliacoes=useRecords('avaliacoes',admin?'':'estabelecimentoId',admin?'':access.entidadeId,'criadoEm',50);
  const lojas=useRecords('estabelecimentos','','','nome',200,admin);
  const [form,setForm]=useState({codigo:'',escopo:admin?'plataforma':'loja',tipo:'percentual',valor:'10',minimo:'',limiteUso:'',inicio:'',fim:'',descricao:'',estabelecimentoId:''});
  const action=useAction();
  const set=(k,v)=>setForm(f=>({...f,[k]:v}));
  const submit=e=>{e.preventDefault();action.run(()=>call('salvarCupom',{
    ...(admin&&form.escopo==='loja'?{estabelecimentoId:form.estabelecimentoId}:{}),
    cupom:{codigo:form.codigo,escopo:form.escopo,tipo:form.tipo,
      ...(form.tipo==='percentual'?{valor:Number(form.valor)}:{valorCentavos:Math.round(Number(String(form.valor).replace(',','.'))*100)}),
      minimoCentavos:form.minimo?Math.round(Number(String(form.minimo).replace(',','.'))*100):0,
      limiteUso:Number(form.limiteUso)||0,inicio:form.inicio,fim:form.fim,descricao:form.descricao,ativo:true}
  }),'Cupom salvo e já vale no cardápio.')};
  const media=avaliacoes.items.length?(avaliacoes.items.reduce((n,a)=>n+a.nota,0)/avaliacoes.items.length).toFixed(1):null;
  return <Page title="Cupons e avaliações" subtitle={admin?'Você libera cupom da plataforma (todas as lojas) ou de uma loja específica.':'Você libera cupons só da sua loja.'}>
    <Notice message={action.message}/>
    <section className="panel"><h2>Novo cupom</h2>
      <form className="form" onSubmit={submit}><div className="form-grid">
        <Field label="Código" required><input required value={form.codigo} onChange={e=>set('codigo',e.target.value.toUpperCase())} placeholder="BEMVINDO10"/></Field>
        {admin&&<Field label="Escopo"><select value={form.escopo} onChange={e=>set('escopo',e.target.value)}>
          <option value="plataforma">Plataforma — todas as lojas</option><option value="loja">Uma loja específica</option></select></Field>}
        {admin&&form.escopo==='loja'&&<Field label="Loja" required><select required value={form.estabelecimentoId} onChange={e=>set('estabelecimentoId',e.target.value)}>
          <option value="">Selecione…</option>{lojas.items.map(l=><option key={l.id} value={l.id}>{l.nome}</option>)}</select></Field>}
        <Field label="Desconto"><select value={form.tipo} onChange={e=>set('tipo',e.target.value)}>
          <option value="percentual">Percentual (%)</option><option value="fixo">Valor fixo (R$)</option></select></Field>
        <Field label={form.tipo==='percentual'?'Percentual (1–90)':'Valor (R$)'} required><input required inputMode="decimal" value={form.valor} onChange={e=>set('valor',e.target.value)}/></Field>
        <Field label="Pedido mínimo (R$, opcional)"><input inputMode="decimal" value={form.minimo} onChange={e=>set('minimo',e.target.value)}/></Field>
        <Field label="Limite de usos (0 = sem limite)"><input inputMode="numeric" value={form.limiteUso} onChange={e=>set('limiteUso',e.target.value)}/></Field>
        <Field label="Início (opcional)"><input type="date" value={form.inicio} onChange={e=>set('inicio',e.target.value)}/></Field>
        <Field label="Fim (opcional)"><input type="date" value={form.fim} onChange={e=>set('fim',e.target.value)}/></Field>
        <Field label="Descrição (opcional)"><input value={form.descricao} onChange={e=>set('descricao',e.target.value)} placeholder="10% na primeira compra"/></Field>
      </div>
      <small>Desconto incide só sobre os produtos; taxa de entrega e taxa do pedido não mudam. Preço é recalculado no servidor.</small>
      <Button disabled={action.busy}>{action.busy?'Salvando…':'Liberar cupom'}</Button></form></section>
    <section className="panel"><h2>Cupons liberados</h2><State state={cupons}>
      {!cupons.items.length?<Empty>Nenhum cupom ainda.</Empty>:<ul className="cart-list">{cupons.items.map(c=><li key={c.id}>
        <span><strong>{c.codigo}</strong> · {c.tipo==='percentual'?c.valor+'%':brl(c.valor)} · {c.escopo==='plataforma'?'plataforma (todas)':'loja'}<br/>
        <small>{c.ativo?'Ativo':'Desativado'} · usos {c.usos||0}{c.limiteUso?' de '+c.limiteUso:''}{c.minimoCentavos?' · mínimo '+brl(c.minimoCentavos):''}{c.fim?' · até '+c.fim:''}</small></span>
        {c.ativo&&<Button secondary disabled={action.busy} onClick={()=>action.run(()=>call('excluirCupom',{id:c.id}),'Cupom desativado.')}>Desativar</Button>}
      </li>)}</ul>}</State></section>
    <section className="panel"><h2>Avaliações dos clientes{media?' · média ★ '+media:''}</h2><State state={avaliacoes}>
      {!avaliacoes.items.length?<Empty>Nenhuma avaliação ainda.</Empty>:<ul className="cart-list">{avaliacoes.items.map(a=><li key={a.id}>
        <span>{'★'.repeat(a.nota)}{'☆'.repeat(5-a.nota)} {a.notaEntrega?'· entrega '+'★'.repeat(a.notaEntrega):''}<br/>
        <small>{a.clienteNome} · {date(a.criadoEm)}{a.comentario?' · “'+a.comentario+'”':''}</small></span></li>)}</ul>}</State></section>
  </Page>;
}
