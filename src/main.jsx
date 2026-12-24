import React,{Component,useState} from 'react';
import ReactDOM from 'react-dom/client';
import {BrowserRouter,Routes,Route,Navigate,NavLink,Link} from 'react-router-dom';
import {useSession,logout} from './services';
import {Login} from './pages/Auth';
import {Registry,RegistryForm} from './pages/Registry';
import {Dashboard,Monitoring,Finance,Rates,StoreProfile} from './pages/Dashboard';
import {Deliveries,NewDelivery,Legacy} from './pages/Deliveries';
import {MenuManager,AdminMenuPlans} from './pages/MenuManager';
import {Customers} from './pages/Customers';
import {PublicMenu} from './pages/PublicMenu';
import './styles.css';
import './menu.css';

class ErrorBoundary extends Component{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}};
  componentDidCatch(error,info){console.error('Falha inesperada na interface',error,info)}
  render(){if(!this.state.failed)return this.props.children;return <main className="center"><section className="panel blocked"><h1>Algo deu errado</h1><p>Não foi possível carregar esta tela. Seus dados não foram alterados.</p><button className="btn" onClick={()=>window.location.reload()}>Tentar novamente</button></section></main>}
}

const adminSections=[['Operação',[['/admin','Visão geral','▦'],['/admin/mapa','Mapa operacional','◎'],['/admin/entregas','Entregas','▤']]],['Cadastros',[['/admin/estabelecimentos','Estabelecimentos','▣'],['/admin/motoboys','Motoboys','◇'],['/admin/clientes','Clientes','◇']]],['Gestão',[['/admin/financeiro','Financeiro','◈'],['/admin/planos-cardapio','Planos de cardápio','▤'],['/admin/configuracoes','Configurações','⚙'],['/admin/legado','Histórico anterior','◷']]]];
const storeSections=[['Operação',[['/loja','Visão geral','▦'],['/loja/nova-entrega','Chamar motoboy','＋'],['/loja/entregas','Minhas entregas','▤']]],['Relacionamento',[['/loja/cardapio','Meu cardápio','▤'],['/loja/clientes','Meus clientes','◇']]],['Conta',[['/loja/financeiro','Financeiro','◈'],['/loja/perfil','Minha loja','▣']]]];
function Shell({access,children}){
  const [open,setOpen]=useState(false),admin=access.papel==='adm',sections=admin?adminSections:storeSections;
  return <div className="shell"><aside className={'sidebar '+(open?'open':'')}><Link className="brand" to={admin?'/admin':'/loja'}><span className="brandmark">TC</span><span>Tocou, Chegou<small>Gestão de entregas</small></span></Link><div className="nav-label">{admin?'ADMINISTRAÇÃO':'ESTABELECIMENTO'}</div><nav aria-label={admin?'Menu administrativo':'Menu do estabelecimento'}>{sections.map(([label,items])=><section className="nav-section" key={label}><span className="nav-section-label">{label}</span>{items.map(([to,name,icon])=><NavLink key={to} end={to===(admin?'/admin':'/loja')} to={to} onClick={()=>setOpen(false)}><span aria-hidden="true">{icon}</span>{name}</NavLink>)}</section>)}</nav><div className="sidebar-footer"><span className="avatar">{(access.nome||'U')[0]}</span><div><strong>{access.nome}</strong><small>{admin?'Administrador':'Estabelecimento'}</small></div></div></aside>
    {open&&<button className="scrim" aria-label="Fechar menu" onClick={()=>setOpen(false)}/>}<div className="workspace"><header className="topbar"><button className="mobile-toggle" aria-label="Abrir menu" aria-expanded={open} onClick={()=>setOpen(!open)}>☰</button><span className="top-label">Central {admin?'administrativa':'do estabelecimento'}</span><span className="top-spacer"/><span className="user-name">{access.nome}</span><button className="btn secondary" onClick={logout}>Sair</button></header><main className="content">{children}</main></div></div>
}
function App(){
  const {loading,user,access,error}=useSession();
  if(loading)return <main className="center"><div className="spinner"/><p>Verificando acesso…</p></main>;
  if(!user)return <Login/>;
  if(!access||access.ativo!==true||!['adm','estabelecimento','motoboy'].includes(access.papel))return <main className="center"><div className="panel blocked"><h1>Acesso não habilitado</h1><p>{error==='Sua senha foi redefinida. Entre novamente.'?error:error?'Não foi possível verificar as permissões.':'Seu cadastro precisa ser vinculado ou reativado pela administração. Solicite a habilitação do seu acesso.'}</p><button className="btn" onClick={logout}>Sair</button></div></main>;
  if(access.papel==='motoboy')return <main className="center"><div className="panel blocked"><h1>Olá, {access.nome}</h1><p>Utilize o aplicativo Tocou, Chegou para gerenciar sua disponibilidade e entregas.</p><button className="btn" onClick={logout}>Sair</button></div></main>;
  const admin=access.papel==='adm';
  return <Shell access={access}><Routes>{admin?<><Route path="/admin" element={<Dashboard access={access}/>}/><Route path="/admin/mapa" element={<Monitoring/>}/><Route path="/admin/estabelecimentos" element={<Registry key="est" type="estabelecimento"/>}/><Route path="/admin/estabelecimentos/novo" element={<RegistryForm key="est-new" type="estabelecimento" create/>}/><Route path="/admin/estabelecimentos/:id" element={<RegistryForm key="est-edit" type="estabelecimento"/>}/><Route path="/admin/motoboys" element={<Registry key="moto" type="motoboy"/>}/><Route path="/admin/motoboys/novo" element={<RegistryForm key="moto-new" type="motoboy" create/>}/><Route path="/admin/motoboys/:id" element={<RegistryForm key="moto-edit" type="motoboy"/>}/><Route path="/admin/entregas" element={<Deliveries access={access}/>}/><Route path="/admin/financeiro" element={<Finance access={access}/>}/><Route path="/admin/planos-cardapio" element={<AdminMenuPlans/>}/><Route path="/admin/clientes" element={<Customers key="admin-clientes" access={access}/>}/><Route path="/admin/configuracoes" element={<Rates/>}/><Route path="/admin/legado" element={<Legacy/>}/></>:<><Route path="/loja" element={<Dashboard access={access}/>}/><Route path="/loja/nova-entrega" element={<NewDelivery access={access}/>}/><Route path="/loja/entregas" element={<Deliveries access={access}/>}/><Route path="/loja/financeiro" element={<Finance access={access}/>}/><Route path="/loja/cardapio" element={<MenuManager access={access}/>}/><Route path="/loja/clientes" element={<Customers key="loja-clientes" access={access}/>}/><Route path="/loja/perfil" element={<StoreProfile access={access}/>}/></>}<Route path="*" element={<Navigate replace to={admin?'/admin':'/loja'}/>}/></Routes></Shell>
}
ReactDOM.createRoot(document.getElementById('root')).render(<ErrorBoundary><BrowserRouter><Routes><Route path="/cardapio/:slug" element={<PublicMenu/>}/><Route path="*" element={<App/>}/></Routes></BrowserRouter></ErrorBoundary>);
