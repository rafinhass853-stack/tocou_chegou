import React,{useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {signInWithEmailAndPassword} from 'firebase/auth';
import {firebaseContext} from '../firebase';
import {useSession,logout,call,useRecords,useDoc,brl,date,useAction,friendlyError} from '../services';
import {Notice,Metric} from '../components/UI';
import {summarizeOrders} from '../panelInsights';
import {Logo} from '../components/Logo';
import {enablePush} from '../push';
import {maskPhone,maskDocument,parseCustomerIdentifier,maskCustomerIdentifier,customerLoginIdentifier} from '../credentials';
import {AddressInput} from '../components/Maps';
import {emptyAddress,normalizeAddress,addressFromPlace,hasCoords} from '../customerAddress';

export function Cliente(){
  const {loading,user,access}=useSession('cliente');
  // Login fácil: celular ou CPF -> existe pede senha; novo cria a 1ª senha.
  const [step,setStep]=useState('identificador'),[tipo,setTipo]=useState('celular'),[loginEmail,setLoginEmail]=useState('');
  const [form,setForm]=useState({identificador:'',nome:'',celular:'',cpf:'',senha:'',confirma:'',aceite:false}),action=useAction();
  const perfil=useDoc('clientesConta',access?.papel==='cliente'?user?.uid:null);
  const pedidos=useRecords('pedidos','clienteUid',user?.uid||'x','criadoEm',50,access?.papel==='cliente');
  const [nome,setNome]=useState(''),[endereco,setEndereco]=useState(emptyAddress()),[cpfPerfil,setCpfPerfil]=useState(''),filledFor=useRef(null);
  // Ao logar, perfil e endereço salvo (com localização) vêm preenchidos.
  useEffect(()=>{const item=perfil.item;if(item&&filledFor.current!==user?.uid){filledFor.current=user?.uid;setNome(item.nome||'');setEndereco(normalizeAddress(item.enderecos?.[0]));setCpfPerfil(item.cpf?maskDocument(item.cpf,11):'')} },[perfil.item,user?.uid]);
  if(loading)return <main className="center"><div className="spinner"/><p>Verificando acesso…</p></main>;
  if(!user){
    const parsed=parseCustomerIdentifier(form.identificador);
    const continuar=async e=>{e.preventDefault();
      const r=await action.run(async()=>{
        if(!parsed)throw Error('Informe seu celular com DDD ou seu CPF completo.');
        return call('verificarAcessoCliente',{identificador:form.identificador,tipo:parsed.ambiguo?tipo:parsed.tipo});
      },'');
      if(!r?.ok)return;
      if(r.existe){setLoginEmail(r.loginEmail);setStep('senha')}
      else{setForm(f=>({...f,celular:r.tipo==='celular'?maskPhone(f.identificador):f.celular,cpf:r.tipo==='cpf'?maskDocument(f.identificador,11):f.cpf,senha:'',confirma:''}));setStep('cadastro')}
    };
    const entrar=async e=>{e.preventDefault();
      await action.run(async()=>{try{await signInWithEmailAndPassword(firebaseContext('cliente').auth,loginEmail,form.senha)}catch{throw Error('Senha inválida. Confira e tente de novo.')}return {ok:true}},'Bem-vindo!');
    };
    const criar=async e=>{e.preventDefault();
      if(form.senha!==form.confirma){action.run(async()=>{throw Error('As senhas não conferem.')});return}
      const r=await action.run(()=>call('cadastrarContaCliente',{nome:form.nome,celular:form.celular,cpf:form.cpf,senha:form.senha,aceite:form.aceite}),'Conta criada!');
      if(r?.ok)await action.run(async()=>{await signInWithEmailAndPassword(firebaseContext('cliente').auth,await customerLoginIdentifier(form.celular),form.senha);return {ok:true}},'Bem-vindo!');
    };
    return <main className="center"><section className="panel" style={{maxWidth:440,width:'100%'}}>
    <Logo sub="Minha conta"/>
    <h1>{step==='cadastro'?'Primeiro acesso':step==='senha'?'Digite sua senha':'Entrar ou criar conta'}</h1>
    {step==='identificador'&&<form className="form" onSubmit={continuar}>
      <label>Celular ou CPF<input required inputMode="numeric" value={form.identificador} onChange={e=>setForm({...form,identificador:maskCustomerIdentifier(e.target.value)})} autoComplete="username" placeholder="(16) 99999-9999 ou 000.000.000-00"/></label>
      {parsed?.ambiguo&&<div className="toolbar" role="radiogroup" aria-label="Tipo de acesso">
        <button type="button" className={'btn '+(tipo==='celular'?'':'secondary')} onClick={()=>setTipo('celular')}>Isso é meu celular</button>
        <button type="button" className={'btn '+(tipo==='cpf'?'':'secondary')} onClick={()=>setTipo('cpf')}>Isso é meu CPF</button></div>}
      <small>Se você já tem conta, pedimos sua senha. Se é a primeira vez, você cria sua senha aqui mesmo.</small>
      <Notice message={action.message}/>
      <button className="btn" disabled={action.busy}>{action.busy?'Aguarde…':'Continuar'}</button>
    </form>}
    {step==='senha'&&<form className="form" onSubmit={entrar}>
      <p>Conta encontrada para <strong>{form.identificador}</strong>.</p>
      <label>Senha<input required type="password" value={form.senha} onChange={e=>setForm({...form,senha:e.target.value})} autoComplete="current-password" autoFocus/></label>
      <Notice message={action.message}/>
      <button className="btn" disabled={action.busy}>{action.busy?'Aguarde…':'Entrar'}</button>
      <button type="button" className="btn secondary" onClick={()=>{setStep('identificador');setForm(f=>({...f,senha:''}))}}>Usar outro celular ou CPF</button>
    </form>}
    {step==='cadastro'&&<form className="form" onSubmit={criar}>
      <p>Primeiro acesso — crie sua conta para comprar em todos os restaurantes.</p>
      <label>Nome completo<input required value={form.nome} onChange={e=>setForm({...form,nome:e.target.value})} autoComplete="name"/></label>
      <label>Celular (WhatsApp)<input required type="tel" value={form.celular} onChange={e=>setForm({...form,celular:maskPhone(e.target.value)})} autoComplete="tel" placeholder="(16) 99999-9999"/></label>
      <label>CPF (opcional, para entrar por ele também)<input inputMode="numeric" value={form.cpf} onChange={e=>setForm({...form,cpf:maskDocument(e.target.value,11)})} placeholder="000.000.000-00"/></label>
      <label>Crie sua senha<input required type="password" value={form.senha} onChange={e=>setForm({...form,senha:e.target.value})} autoComplete="new-password"/><small>Mínimo de 10 caracteres.</small></label>
      <label>Repita a senha<input required type="password" value={form.confirma} onChange={e=>setForm({...form,confirma:e.target.value})} autoComplete="new-password"/></label>
      <label className="check"><input type="checkbox" required checked={form.aceite} onChange={e=>setForm({...form,aceite:e.target.checked})}/> Autorizo salvar meus dados para pedidos e acompanhamento.</label>
      <Notice message={action.message}/>
      <button className="btn" disabled={action.busy}>{action.busy?'Aguarde…':'Criar conta e entrar'}</button>
      <button type="button" className="btn secondary" onClick={()=>setStep('identificador')}>Voltar</button>
    </form>}
    <p><Link to="/">← Ver restaurantes</Link></p>
  </section></main>;
  }
  if(!access||access.papel!=='cliente')return <main className="center"><section className="panel blocked"><h1>Conta não é de cliente</h1><p>Esta conta pertence a outro acesso da plataforma.</p><button className="btn" onClick={()=>logout('cliente')}>Sair</button></section></main>;
  const favoritos=perfil.item?.favoritos||[];
  return <main className="content" style={{maxWidth:860,margin:'0 auto',padding:16}}>
    <header className="page-header"><div><h1>Olá, {perfil.item?.nome||access.nome}</h1><p>Seus pedidos, favoritos e endereço salvo.</p></div>
    <div className="toolbar"><Link className="btn secondary" to="/">Restaurantes</Link><button className="btn secondary" onClick={()=>logout('cliente')}>Sair</button></div></header>
    <Notice message={action.message}/>
    <section className="panel"><h2>Cartões e pagamento</h2><p>Cartões ficam salvos com segurança na sua conta do Mercado Pago na hora de pagar — a plataforma nunca guarda número de cartão.</p></section>
    <section className="panel"><h2>Notificações</h2><p>Receba aviso quando o pedido mudar de status.</p>
      <button className="btn" disabled={action.busy} onClick={()=>action.run(async()=>{const r=await enablePush();if(!r.ok)throw Error(r.mensagem);return r})}>Ativar notificações neste aparelho</button></section>
    {(()=>{const ins=summarizeOrders(pedidos.items);return <section className="panel" aria-label="Resumo da sua conta"><h2>Resumo</h2><div className="metrics"><Metric label="Pedidos carregados" value={pedidos.loading||pedidos.error?'—':ins.total} detail="Até 50 mais recentes"/><Metric label="Entregues" value={pedidos.loading||pedidos.error?'—':ins.entregues} detail="Na janela carregada"/><Metric label="Total em entregues" value={pedidos.loading||pedidos.error?'—':brl(ins.receitaEntreguesCentavos)} detail="Na janela carregada"/><Metric label="Favoritos" value={favoritos.length}/></div></section>})()}
    <section className="panel"><h2>Meus pedidos</h2>
      {pedidos.loading?<p role="status">Carregando seus pedidos…</p>:pedidos.error?<p role="alert">Não foi possível carregar seus pedidos. Verifique a conexão e recarregue a página.</p>:!pedidos.items.length?<p>Nenhum pedido ainda nesta conta. Peça pelo cardápio de um restaurante logado aqui.</p>:
      <ul className="cart-list">{pedidos.items.map(p=><li key={p.id}><span><strong>{p.estabelecimentoNome}</strong> · #{p.id.slice(-8)} · {date(p.criadoEm)}<br/><small>{{novo:'Pedido recebido',aceito:'Aceito pela loja',preparando:'Em preparo',pronto:'Pronto',saiu_para_entrega:'Saiu para entrega',entregue:'Entregue',recusado:'Recusado',cancelado:'Cancelado'}[p.status]||p.status}{p.pagamentoOnline?.status==='pago'?' · pagamento confirmado':['pix_online','debito_online','cartao_online'].includes(p.formaPagamento)?' · aguardando pagamento':''} · {brl(p.totalCentavos)}{p.descontoCentavos?' · desconto '+brl(p.descontoCentavos):''}</small></span>
      <Link className="btn secondary" to={'/cardapio/'+p.slug}>Pedir de novo</Link></li>)}</ul>}</section>
    <section className="panel"><h2>Favoritos</h2>
      {!favoritos.length?<p>Nenhum favorito salvo.</p>:<ul className="cart-list">{favoritos.map(s=><li key={s}><span>{s}</span><span className="toolbar"><Link className="btn secondary" to={'/cardapio/'+s}>Abrir</Link>
      <button className="btn secondary" disabled={action.busy} onClick={()=>action.run(()=>call('salvarPerfilCliente',{nome:nome||perfil.item.nome,enderecos:perfil.item.enderecos||[],favoritos:favoritos.filter(x=>x!==s)}),'Favorito removido.')}>Remover</button></span></li>)}</ul>}</section>
    <section className="panel"><h2>Meu perfil</h2>
      <form className="form" onSubmit={e=>{e.preventDefault();action.run(()=>call('salvarPerfilCliente',{nome,cpf:cpfPerfil,enderecos:endereco.texto?[{rotulo:'Casa',...endereco}]:[],favoritos}),hasCoords(endereco)?'Perfil e localização salvos.':'Perfil salvo. Escolha o endereço na lista do Google para salvar a localização certinha.')}}>
        <label>Nome completo<input value={nome} onChange={e=>setNome(e.target.value)}/></label>
        <label>Endereço salvo (escolha na lista para salvar a localização)<AddressInput value={endereco.texto} placeholder="Digite rua e bairro e escolha na lista" onChange={v=>setEndereco(x=>({...x,texto:v,lat:null,lng:null}))} onSelect={sel=>setEndereco(x=>addressFromPlace(sel,x))}/></label>
        <div className="form-grid">
        <label>Número<input value={endereco.numero} onChange={e=>setEndereco(x=>({...x,numero:e.target.value}))}/></label>
        <label>Complemento<input value={endereco.complemento} onChange={e=>setEndereco(x=>({...x,complemento:e.target.value}))} placeholder="Apto, bloco, referência"/></label>
        <label>Bairro<input value={endereco.bairro} onChange={e=>setEndereco(x=>({...x,bairro:e.target.value}))}/></label>
        <label>Cidade<input value={endereco.cidade} onChange={e=>setEndereco(x=>({...x,cidade:e.target.value}))}/></label>
        <label>UF<input value={endereco.uf} maxLength={2} onChange={e=>setEndereco(x=>({...x,uf:e.target.value.toUpperCase()}))}/></label>
        <label>CEP<input value={endereco.cep} onChange={e=>setEndereco(x=>({...x,cep:e.target.value}))}/></label>
        </div>
        {endereco.texto&&!hasCoords(endereco)&&<small>⚠️ Endereço digitado sem escolher na lista: escolha uma sugestão do Google para salvar a localização e amarrar a rota do motoboy.</small>}
        {hasCoords(endereco)&&<small>✓ Localização salva neste endereço — a rota do motoboy usa este ponto.</small>}
        <label>Celular de acesso<input value={perfil.item?.celular?maskPhone(perfil.item.celular):''} readOnly/></label>
        <label>CPF para entrar também por ele (opcional)<input inputMode="numeric" value={cpfPerfil} onChange={e=>setCpfPerfil(maskDocument(e.target.value,11))} placeholder="000.000.000-00"/></label>
        <Notice message={action.message}/><button className="btn" disabled={action.busy}>{action.busy?'Salvando…':'Salvar perfil e endereço'}</button>
      </form></section>
  </main>;
}
