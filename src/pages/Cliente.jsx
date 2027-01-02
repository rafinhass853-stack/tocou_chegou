import React,{useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {signInWithEmailAndPassword} from 'firebase/auth';
import {firebaseContext} from '../firebase';
import {useSession,logout,call,useRecords,useDoc,brl,date,useAction,friendlyError} from '../services';
import {Notice} from '../components/UI';
import {Logo} from '../components/Logo';
import {enablePush} from '../push';
import {maskPhone,normalizePhoneBR} from '../credentials';

export function Cliente(){
  const {loading,user,access}=useSession('cliente');
  const [mode,setMode]=useState('login'),[form,setForm]=useState({nome:'',email:'',celular:'',senha:'',aceite:false}),action=useAction();
  const perfil=useDoc('clientesConta',access?.papel==='cliente'?user?.uid:null);
  const pedidos=useRecords('pedidos','clienteUid',user?.uid||'x','criadoEm',50,access?.papel==='cliente');
  const [nome,setNome]=useState(''),[endereco,setEndereco]=useState('');
  useEffect(()=>{if(perfil.item){setNome(perfil.item.nome||'');setEndereco(perfil.item.enderecos?.[0]?.texto||'')}},[perfil.item?.nome]);
  if(loading)return <main className="center"><div className="spinner"/><p>Verificando acesso…</p></main>;
  if(!user)return <main className="center"><section className="panel" style={{maxWidth:440,width:'100%'}}>
    <Logo sub="Minha conta"/>
    <h1>{mode==='login'?'Entrar':'Criar conta'}</h1>
    <form className="form" onSubmit={async e=>{e.preventDefault();
      if(mode==='login'){const r=await action.run(async()=>{try{const login=form.email.trim().toLowerCase(),phone=normalizePhoneBR(login),email=login.includes('@')?login:phone?'cliente'+phone+'@tocouchegou.com':'';if(!email)throw Error('Celular/e-mail ou senha inválidos.');await signInWithEmailAndPassword(firebaseContext('cliente').auth,email,form.senha)}catch(err){throw Error('Celular/e-mail ou senha inválidos.')}return {ok:true}},'Bem-vindo!');}
      else{const r=await action.run(()=>call('cadastrarContaCliente',{nome:form.nome,email:form.email,celular:form.celular,senha:form.senha,aceite:form.aceite}),'Conta criada! Agora faça login.');if(r?.ok)setMode('login')}}}>
      {mode==='cadastro'&&<><label>Nome completo<input required value={form.nome} onChange={e=>setForm({...form,nome:e.target.value})} autoComplete="name"/></label>
      <label>Celular (WhatsApp)<input required type="tel" value={form.celular} onChange={e=>setForm({...form,celular:maskPhone(e.target.value)})} autoComplete="tel" placeholder="(16) 99999-9999"/></label></>}
      <label>{mode==='login'?'Celular ou e-mail':'E-mail (opcional)'}<input required={mode==='login'} type={mode==='login'?'text':'email'} value={form.email} onChange={e=>setForm({...form,email:e.target.value})} autoComplete="email"/></label>
      <label>Senha<input required type="password" value={form.senha} onChange={e=>setForm({...form,senha:e.target.value})} autoComplete={mode==='login'?'current-password':'new-password'}/>{mode==='cadastro'&&<small>Mínimo de 10 caracteres.</small>}</label>
      {mode==='cadastro'&&<label className="check"><input type="checkbox" required checked={form.aceite} onChange={e=>setForm({...form,aceite:e.target.checked})}/> Autorizo salvar meus dados para pedidos e acompanhamento.</label>}
      <Notice message={action.message}/>
      <button className="btn" disabled={action.busy}>{action.busy?'Aguarde…':mode==='login'?'Entrar':'Criar conta'}</button>
    </form>
    <button className="btn secondary" onClick={()=>setMode(mode==='login'?'cadastro':'login')}>{mode==='login'?'Ainda não tenho conta':'Já tenho conta'}</button>
    <p><Link to="/">← Ver restaurantes</Link></p>
  </section></main>;
  if(!access||access.papel!=='cliente')return <main className="center"><section className="panel blocked"><h1>Conta não é de cliente</h1><p>Esta conta pertence a outro acesso da plataforma.</p><button className="btn" onClick={()=>logout('cliente')}>Sair</button></section></main>;
  const favoritos=perfil.item?.favoritos||[];
  return <main className="content" style={{maxWidth:860,margin:'0 auto',padding:16}}>
    <header className="page-header"><div><h1>Olá, {perfil.item?.nome||access.nome}</h1><p>Seus pedidos, favoritos e endereço salvo.</p></div>
    <div className="toolbar"><Link className="btn secondary" to="/">Restaurantes</Link><button className="btn secondary" onClick={()=>logout('cliente')}>Sair</button></div></header>
    <Notice message={action.message}/>
    <section className="panel"><h2>Cartões e pagamento</h2><p>Cartões ficam salvos com segurança na sua conta do Mercado Pago na hora de pagar — a plataforma nunca guarda número de cartão.</p></section>
    <section className="panel"><h2>Notificações</h2><p>Receba aviso quando o pedido mudar de status.</p>
      <button className="btn" disabled={action.busy} onClick={()=>action.run(async()=>{const r=await enablePush();if(!r.ok)throw Error(r.mensagem);return r})}>Ativar notificações neste aparelho</button></section>
    <section className="panel"><h2>Meus pedidos</h2>
      {!pedidos.items.length?<p>Nenhum pedido ainda nesta conta. Peça pelo cardápio de um restaurante logado aqui.</p>:
      <ul className="cart-list">{pedidos.items.map(p=><li key={p.id}><span><strong>{p.estabelecimentoNome}</strong> · #{p.id.slice(-8)} · {date(p.criadoEm)}<br/><small>{p.status} · {brl(p.totalCentavos)}{p.descontoCentavos?' · desconto '+brl(p.descontoCentavos):''}</small></span>
      <Link className="btn secondary" to={'/cardapio/'+p.slug}>Pedir de novo</Link></li>)}</ul>}</section>
    <section className="panel"><h2>Favoritos</h2>
      {!favoritos.length?<p>Nenhum favorito salvo.</p>:<ul className="cart-list">{favoritos.map(s=><li key={s}><span>{s}</span><span className="toolbar"><Link className="btn secondary" to={'/cardapio/'+s}>Abrir</Link>
      <button className="btn secondary" disabled={action.busy} onClick={()=>action.run(()=>call('salvarPerfilCliente',{nome:nome||perfil.item.nome,enderecos:perfil.item.enderecos||[],favoritos:favoritos.filter(x=>x!==s)}),'Favorito removido.')}>Remover</button></span></li>)}</ul>}</section>
    <section className="panel"><h2>Meu perfil</h2>
      <form className="form" onSubmit={e=>{e.preventDefault();action.run(()=>call('salvarPerfilCliente',{nome,enderecos:endereco?[{rotulo:'Casa',texto:endereco,numero:'',complemento:''}]:[],favoritos}),'Perfil salvo.')}}>
        <label>Nome completo<input value={nome} onChange={e=>setNome(e.target.value)}/></label>
        <label>Endereço salvo<input value={endereco} onChange={e=>setEndereco(e.target.value)} placeholder="Rua, bairro, cidade"/></label>
        <button className="btn" disabled={action.busy}>Salvar perfil</button>
      </form></section>
  </main>;
}
