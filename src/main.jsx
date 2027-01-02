import React,{Component,Suspense,lazy,useEffect,useState} from 'react';
import ReactDOM from 'react-dom/client';
import {BrowserRouter,Routes,Route,Navigate,NavLink,Link,useParams,useLocation,useNavigate} from 'react-router-dom';
import {loginContextForPath,canUseLoginContext,logoutPathForAccess,personNameForAccess} from './accessRoutes';
import {useSession,logout,useDoc,setAdmStoreId} from './services';
import {Login} from './pages/Auth';
import {shouldReloadForChunkError,clearChunkReloadFlag} from './chunkReload';
// Telas internas sob demanda: vitrine/cardápio/motoboy abrem sem baixar o painel inteiro.
// Se a aba é antiga e o chunk do deploy anterior saiu do ar, recarrega uma
// vez para buscar o index.html atual em vez de cair no "Algo deu errado".
const lazyPage=(load,name)=>lazy(()=>load().then(m=>{clearChunkReloadFlag(sessionStorage);return {default:m[name]}}).catch(error=>{
  if(shouldReloadForChunkError(sessionStorage)){window.location.reload();return new Promise(()=>{})}
  throw error;
}));
const Registry=lazyPage(()=>import('./pages/Registry'),'Registry'),RegistryForm=lazyPage(()=>import('./pages/Registry'),'RegistryForm');
const Dashboard=lazyPage(()=>import('./pages/Dashboard'),'Dashboard'),Monitoring=lazyPage(()=>import('./pages/Dashboard'),'Monitoring'),StoreMap=lazyPage(()=>import('./pages/Dashboard'),'StoreMap'),Finance=lazyPage(()=>import('./pages/Dashboard'),'Finance'),Rates=lazyPage(()=>import('./pages/Dashboard'),'Rates'),StoreProfile=lazyPage(()=>import('./pages/Dashboard'),'StoreProfile');
const Deliveries=lazyPage(()=>import('./pages/Deliveries'),'Deliveries'),NewDelivery=lazyPage(()=>import('./pages/Deliveries'),'NewDelivery'),Legacy=lazyPage(()=>import('./pages/Deliveries'),'Legacy');
const MenuManager=lazyPage(()=>import('./pages/MenuManager'),'MenuManager'),AdminMenuPlans=lazyPage(()=>import('./pages/MenuManager'),'AdminMenuPlans');
const Customers=lazyPage(()=>import('./pages/Customers'),'Customers');
const Orders=lazyPage(()=>import('./pages/Orders'),'Orders');
import {Home} from './pages/Home';
const PublicMenu=lazyPage(()=>import('./pages/PublicMenu'),'PublicMenu');
const Motoboy=lazyPage(()=>import('./pages/Motoboy'),'Motoboy');
const Cliente=lazyPage(()=>import('./pages/Cliente'),'Cliente');
const Cupons=lazyPage(()=>import('./pages/Cupons'),'Cupons');
const Mesas=lazyPage(()=>import('./pages/Mesas'),'Mesas');
const Garcom=lazyPage(()=>import('./pages/Garcom'),'Garcom');
import './styles.css';
import './menu.css';
import './home.css';
import './motoboy.css';
import './brand.css';
import './mesas.css';
import {Logo} from './components/Logo';

class ErrorBoundary extends Component{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}};
  componentDidCatch(error,info){console.error('Falha inesperada na interface',error,info)}
  render(){if(!this.state.failed)return this.props.children;return <main className="center"><section className="panel blocked"><h1>Algo deu errado</h1><p>Não foi possível carregar esta tela. Seus dados não foram alterados.</p><button className="btn" onClick={()=>window.location.reload()}>Tentar novamente</button></section></main>}
}

const adminSections=[['Operação',[['/admin','Visão geral','▦'],['/admin/mapa','Mapa operacional','◎'],['/admin/entregas','Entregas','▤'],['/admin/pedidos','Pedidos','▤']]],['Cadastros',[['/admin/estabelecimentos','Estabelecimentos','▣'],['/admin/motoboys','Motoboys','◇'],['/admin/clientes','Clientes','◇']]],['Gestão',[['/admin/financeiro','Financeiro','◈'],['/admin/cupons','Cupons e avaliações','★'],['/admin/planos-cardapio','Cardápios','▤'],['/admin/configuracoes','Configurações','⚙'],['/admin/legado','Histórico anterior','◷']]]];
const storeSections=[['Operação',[['/loja','Visão geral','▦'],['/loja/nova-entrega','Chamar motoboy','＋'],['/loja/pedidos','Pedidos','▤'],['/loja/mesas','Gestão de mesas','▦'],['/loja/entregas','Minhas entregas','▤'],['/loja/pedidos#entrega-propria','Meus motoboys','◇'],['/loja/mapa','Mapa operacional','◎']]],['Relacionamento',[['/loja/cardapio','Meu cardápio','▤'],['/loja/clientes','Meus clientes','◇']]],['Conta',[['/loja/financeiro','Financeiro','◈'],['/loja/cupons','Cupons e avaliações','★'],['/loja/perfil','Minha loja','▣']]]];
function Shell({access,user,children,onLogout}){
  const [open,setOpen]=useState(false),admin=access.papel==='adm',sections=admin?adminSections:storeSections,nomePessoa=personNameForAccess(access,user);
  return <div className="shell"><aside className={'sidebar '+(open?'open':'')}><Link className="brand" to={admin?'/admin':'/loja'}><Logo sub={admin?'Administração':'Gestão de entregas'}/></Link><div className="nav-label">{admin?'ADMINISTRAÇÃO':'ESTABELECIMENTO'}</div><nav aria-label={admin?'Menu administrativo':'Menu do estabelecimento'}>{sections.map(([label,items])=><section className="nav-section" key={label}><span className="nav-section-label">{label}</span>{items.map(([to,name,icon])=><NavLink key={to} end={to===(admin?'/admin':'/loja')} to={to} onClick={()=>setOpen(false)}><span aria-hidden="true">{icon}</span>{name}</NavLink>)}</section>)}</nav><div className="sidebar-footer"><span className="avatar">{nomePessoa[0]}</span><div><strong>{nomePessoa}</strong><small>{admin?'Administrador':'Estabelecimento'}</small></div></div></aside>
    {open&&<button className="scrim" aria-label="Fechar menu" onClick={()=>setOpen(false)}/>}<div className="workspace"><header className="topbar"><button className="mobile-toggle" aria-label="Abrir menu" aria-expanded={open} onClick={()=>setOpen(!open)}>☰</button><span className="top-label">Central {admin?'administrativa':'do estabelecimento'}</span><span className="top-spacer"/><span className="user-name">{nomePessoa}</span><button className="btn secondary" onClick={onLogout}>Sair</button></header><main className="content"><Suspense fallback={<p>Carregando…</p>}>{children}</Suspense></main></div></div>
}

// ADM opens the store exactly as the client sees it, reusing store pages with a synthetic access.
function AdminStoreView(){
  const {id,tab='visao'}=useParams(),store=useDoc('estabelecimentos',id);
  useEffect(()=>{setAdmStoreId(id);return()=>setAdmStoreId(null)},[id]);
  if(store.loading)return <p>Carregando loja…</p>;
  if(!store.item)return <section className="panel"><h2>Estabelecimento não encontrado</h2><Link className="btn" to="/admin/estabelecimentos">Voltar</Link></section>;
  const access={papel:'estabelecimento',entidadeId:id,nome:store.item.nome,admViewing:true};
  const base='/admin/estabelecimentos/'+id+'/tela';
  const tabs=[['visao','Visão geral'],['nova-entrega','Chamar motoboy'],['pedidos','Pedidos'],['mesas','Mesas'],['entregas','Entregas'],['meus-motoboys','Meus motoboys'],['mapa','Mapa'],['cardapio','Cardápio'],['clientes','Clientes'],['financeiro','Financeiro'],['perfil','Minha loja']];
  return <><section className="notice success"><strong>Visualizando como ADM:</strong> {store.item.nome} — você está na tela do cliente e pode editar/ajustar em nome dele. <Link to="/admin/estabelecimentos">← Voltar aos estabelecimentos</Link> · <Link to={'/admin/estabelecimentos/'+id}>Editar cadastro</Link></section>
  <nav className="toolbar" aria-label="Tela do estabelecimento">{tabs.map(([k,label])=><NavLink key={k} className="small-link" to={k==='visao'?base:base+'/'+k}>{label}</NavLink>)}</nav>
  {tab==='visao'&&<Dashboard access={access}/>}
  {tab==='nova-entrega'&&<NewDelivery access={access}/>}
  {(tab==='pedidos'||tab==='meus-motoboys')&&<Orders access={access}/>}
  {tab==='mesas'&&<Mesas access={access}/>}
  {tab==='entregas'&&<Deliveries access={access}/>}
  {tab==='mapa'&&<StoreMap access={access}/>}
  {tab==='cardapio'&&<MenuManager access={access}/>}
  {tab==='clientes'&&<Customers key={'adm-loja-'+id} access={access}/>}
  {tab==='financeiro'&&<Finance access={access}/>}
  {tab==='perfil'&&<StoreProfile access={access}/>}
  {!tabs.some(([k])=>k===tab)&&<Navigate replace to={base}/>}</>
}
function App(){
  // Sessões distintas por papel: ADM e estabelecimento têm instâncias
  // Firebase próprias; a área aberta decide qual sessão vale aqui, sem
  // derrubar a outra (ex.: logado ADM e abrir login da loja/motoboy).
  const location=useLocation(),navigate=useNavigate(),context=loginContextForPath(location.pathname);
  const admSession=useSession('adm'),lojaSession=useSession('estabelecimento');
  const sessionContext=context?context.tipo:location.pathname.startsWith('/admin')?'adm':location.pathname.startsWith('/loja')?'estabelecimento':admSession.user?'adm':'estabelecimento';
  const {user,access,error}=sessionContext==='adm'?admSession:lojaSession;
  const loading=context||location.pathname.startsWith('/admin')||location.pathname.startsWith('/loja')?(sessionContext==='adm'?admSession.loading:lojaSession.loading):admSession.loading||lojaSession.loading;
  const store=useDoc('estabelecimentos',access?.papel==='estabelecimento'?access.entidadeId:null,'estabelecimento');
  useEffect(()=>{if(user&&access&&context&&!store.loading&&!canUseLoginContext(context,access,store.item?.slug))logout(context.tipo)},[user,access,context?.tipo,context?.slug,store.loading,store.item?.slug]);
  // Sair volta para a tela de login do papel (loja pelo slug dela, ADM pelo
  // portal secreto), não para a vitrine. O destino é guardado antes de
  // encerrar a sessão e consumido uma única vez já sem usuário.
  const sair=async()=>{const destino=logoutPathForAccess(access,store.item?.slug);try{sessionStorage.setItem('tc-pos-logout',destino)}catch{}await logout(sessionContext);navigate(destino,{replace:true})};
  if(loading||(user&&access?.papel==='estabelecimento'&&access.entidadeId&&store.loading))return <main className="center"><div className="spinner"/><p>Verificando acesso…</p></main>;
  if(!user){
    if(context)return <Login contexto={context.tipo} slug={context.slug}/>;
    let destino=null;try{destino=sessionStorage.getItem('tc-pos-logout');if(destino)sessionStorage.removeItem('tc-pos-logout')}catch{}
    return <Navigate replace to={destino&&destino.startsWith('/')&&!destino.startsWith('//')?destino:'/'}/>;
  }
  if(context&&access&&canUseLoginContext(context,access,store.item?.slug))return <Navigate replace to={context.tipo==='adm'?'/admin':'/loja'}/>;
  if(context)return <main className="center"><div className="spinner"/><p>Verificando acesso…</p></main>;
  if(!access||access.ativo!==true||!['adm','estabelecimento','motoboy','motoboy_proprio','cliente'].includes(access.papel))return <main className="center"><div className="panel blocked"><h1>Acesso não habilitado</h1><p>{error==='Sua senha foi redefinida. Entre novamente.'?error:error?'Não foi possível verificar as permissões.':'Seu cadastro precisa ser vinculado ou reativado pela administração. Solicite a habilitação do seu acesso.'}</p><button className="btn" onClick={sair}>Sair</button></div></main>;
  if(['motoboy','motoboy_proprio'].includes(access.papel))return <Navigate replace to="/motoboy"/>;
  if(access.papel==='cliente')return <Navigate replace to="/cliente"/>;
  const admin=access.papel==='adm';
  return <Shell access={access} user={user} onLogout={sair}><Routes>{admin?<><Route path="/admin" element={<Dashboard access={access}/>}/><Route path="/admin/mapa" element={<Monitoring/>}/><Route path="/admin/estabelecimentos" element={<Registry key="est" type="estabelecimento"/>}/><Route path="/admin/estabelecimentos/novo" element={<RegistryForm key="est-new" type="estabelecimento" create/>}/><Route path="/admin/estabelecimentos/:id/tela/:tab?" element={<AdminStoreView/>}/><Route path="/admin/estabelecimentos/:id" element={<RegistryForm key="est-edit" type="estabelecimento"/>}/><Route path="/admin/motoboys" element={<Registry key="moto" type="motoboy"/>}/><Route path="/admin/motoboys/novo" element={<RegistryForm key="moto-new" type="motoboy" create/>}/><Route path="/admin/motoboys/:id" element={<RegistryForm key="moto-edit" type="motoboy"/>}/><Route path="/admin/entregas" element={<Deliveries access={access}/>}/><Route path="/admin/pedidos" element={<Orders access={access}/>}/><Route path="/admin/financeiro" element={<Finance access={access}/>}/><Route path="/admin/cupons" element={<Cupons access={access}/>}/><Route path="/admin/planos-cardapio" element={<AdminMenuPlans/>}/><Route path="/admin/clientes" element={<Customers key="admin-clientes" access={access}/>}/><Route path="/admin/configuracoes" element={<Rates/>}/><Route path="/admin/legado" element={<Legacy/>}/></>:<><Route path="/loja" element={<Dashboard access={access}/>}/><Route path="/loja/nova-entrega" element={<NewDelivery access={access}/>}/><Route path="/loja/pedidos" element={<Orders access={access}/>}/><Route path="/loja/mesas" element={<Mesas access={access}/>}/><Route path="/loja/entregas" element={<Deliveries access={access}/>}/><Route path="/loja/mapa" element={<StoreMap access={access}/>}/><Route path="/loja/financeiro" element={<Finance access={access}/>}/><Route path="/loja/cupons" element={<Cupons access={access}/>}/><Route path="/loja/cardapio" element={<MenuManager access={access}/>}/><Route path="/loja/clientes" element={<Customers key="loja-clientes" access={access}/>}/><Route path="/loja/perfil" element={<StoreProfile access={access}/>}/></>}<Route path="*" element={<Navigate replace to={admin?'/admin':'/loja'}/>}/></Routes></Shell>
}
window.addEventListener('error',e=>console.error('Erro global',e.message));
window.addEventListener('unhandledrejection',e=>console.error('Promessa rejeitada',e.reason?.message||'desconhecido'));
if('serviceWorker'in navigator&&location.pathname.startsWith('/motoboy'))navigator.serviceWorker.register('/firebase-messaging-sw.js').catch(()=>{});
ReactDOM.createRoot(document.getElementById('root')).render(<ErrorBoundary><BrowserRouter><Routes><Route path="/" element={<Home/>}/><Route path="/cardapio/:slug" element={<Suspense fallback={<main className="center"><div className="spinner"/></main>}><PublicMenu/></Suspense>}/><Route path="/motoboy" element={<Suspense fallback={<main className="center"><div className="spinner"/></main>}><Motoboy/></Suspense>}/><Route path="/cliente" element={<Suspense fallback={<main className="center"><div className="spinner"/></main>}><Cliente/></Suspense>}/><Route path="/garcom" element={<Suspense fallback={<main className="center"><div className="spinner"/></main>}><Garcom/></Suspense>}/><Route path="*" element={<App/>}/></Routes></BrowserRouter></ErrorBoundary>);
