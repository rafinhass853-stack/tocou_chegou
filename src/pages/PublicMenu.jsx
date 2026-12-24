import React,{useEffect,useState} from 'react';
import {useParams} from 'react-router-dom';
import {call,brl,useAction,useDoc} from '../services';
import {Button,Notice} from '../components/UI';
import {AddressFields,ContactFields} from '../components/CustomerFields';
import {paymentLabels,promotionActive,promotionFor,promotionTerms} from '../menuUtils';

export function useMenuClock(){
  const [ms,set]=useState(Date.now());useEffect(()=>{const i=setInterval(()=>set(Date.now()),15000);return()=>clearInterval(i)},[]);return ms;
}
function accentText(hex){
  const c=hex.slice(1).match(/.{2}/g)?.map(x=>parseInt(x,16)/255)||[0,0,0];
  const luminance=c.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
  return luminance>.179?'#121827':'#ffffff';
}
function Initial({name}){return <span aria-hidden="true">{(name||'R').trim().slice(0,2).toUpperCase()}</span>}
function FoodCard({item,type,promos,ms}){
  const deal=promotionFor(promos,type,item.id,ms);
  return <article className="food-card">
    {item.imagemUrl?<img className="food-photo" loading="lazy" decoding="async" alt={item.nome} src={item.imagemUrl}/>:<div className="food-photo food-placeholder"><Initial name={item.nome}/></div>}
    <div className="food-body"><div className="food-tags">{deal?<span className="food-badge">{deal.nome}</span>:item.destaque?<span className="food-badge subtle">Destaque</span>:type==='combo'?<span className="food-badge subtle">Combo</span>:null}</div><h3>{item.nome}</h3>{item.descricao&&<p>{item.descricao}</p>}{item.componentes?.length>0&&<ul className="combo-components">{item.componentes.map((x,i)=><li key={i}>{x.quantidade}× {x.nome}</li>)}</ul>}
      <div className="food-prices">{deal&&<del>{brl(item.precoCentavos)}</del>}<strong>{brl(deal?.precoCentavos||item.precoCentavos)}</strong></div>{deal&&promotionTerms(deal)&&<small className="food-terms">{promotionTerms(deal)}</small>}
    </div>
  </article>
}
function PublicCustomerForm({menu}){
  const [data,setData]=useState({nome:'',tipoContato:'telefone',contato:'',enderecos:[],formaPagamento:''}),[aceite,setAceite]=useState(false),[marketing,setMarketing]=useState(false),[website,setWebsite]=useState(''),[done,setDone]=useState(false),action=useAction();
  if(done)return <section className="catalog-registration" id="cadastro"><h2>Cadastro recebido</h2><p>Seu cadastro foi recebido para conferência pelo restaurante. Nenhuma compra ou cobrança foi realizada.</p></section>;
  return <section className="catalog-registration" id="cadastro"><div><h2>Seja cliente de {menu.nome}</h2><p>Cadastre-se gratuitamente e, se desejar, salve um endereço para futuras entregas.</p></div><form className="form" onSubmit={async e=>{e.preventDefault();const r=await action.run(()=>call('cadastrarClientePublico',{slug:menu.slug,...data,aceite,marketing,website}));if(r?.ok){setData({nome:'',tipoContato:'telefone',contato:'',enderecos:[],formaPagamento:''});setDone(true)}}}>
    <ContactFields data={data} setData={setData} methods={menu.pagamentos||[]}/><AddressFields max={1} addresses={data.enderecos} onChange={v=>setData(x=>({...x,enderecos:v}))}/>
    <div className="honeypot" aria-hidden="true"><label>Site<input value={website} onChange={e=>setWebsite(e.target.value)} tabIndex={-1} autoComplete="off"/></label></div>
    <label className="check"><input type="checkbox" required checked={aceite} onChange={e=>setAceite(e.target.checked)}/> Autorizo o restaurante a cadastrar meu nome, contato e os dados opcionais informados para atendimento. A administração da plataforma pode consultar registros para gestão e análise. Posso solicitar correção ou exclusão ao restaurante.</label>
    <label className="check"><input type="checkbox" checked={marketing} onChange={e=>setMarketing(e.target.checked)}/> Quero receber novidades e promoções após a confirmação do meu contato (opcional).</label>
    <small>Não informe dados de cartão, senhas ou documentos. O restaurante confirmará a titularidade do contato. Nenhuma mensagem é enviada automaticamente.</small>
    <Notice message={action.message}/><button className="catalog-button" disabled={action.busy||!aceite}>{action.busy?'Enviando…':'Enviar cadastro'}</button>
  </form></section>;
}
export function CatalogView({menu,preview=false}){
  const [filter,setFilter]=useState('todos'),[search,setSearch]=useState(''),ms=useMenuClock();
  const activeDeals=(menu.promocoes||[]).filter(x=>promotionActive(x,ms));
  const categories=[...new Set((menu.produtos||[]).map(x=>x.categoria))];
  const tabs=[['todos','Todos'],...(activeDeals.length?[['promocoes','Promoções']]:[]),...((menu.combos||[]).length?[['combos','Combos']]:[]),...categories.map(x=>['cat:'+x,x])];
  const match=(x,type)=>[x.nome,x.descricao,x.categoria,...(x.componentes||[]).map(c=>c.nome)].join(' ').toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))&&(filter==='todos'||(filter==='combos'&&type==='combo')||(filter==='cat:'+x.categoria&&type==='produto')||(filter==='promocoes'&&!!promotionFor(activeDeals,type,x.id,ms)));
  const products=(menu.produtos||[]).filter(p=>match(p,'produto')),combos=(menu.combos||[]).filter(p=>match(p,'combo'));
  const accent=/^#[a-f0-9]{6}$/i.test(menu.cor||'')?menu.cor:'#B64324';
  return <main className="catalog" style={{'--catalog-accent':accent,'--catalog-on-accent':accentText(accent)}}>
    <header className="catalog-hero">
      {menu.capaUrl&&<img className="catalog-cover" src={menu.capaUrl} alt="" fetchPriority="high"/>}
      <div className="catalog-hero-shade"/><div className="catalog-brand"><div className="catalog-logo">{menu.logoUrl?<img src={menu.logoUrl} alt=""/>:<Initial name={menu.nome}/>}</div><div><span className="catalog-kicker">Cardápio digital</span><h1>{menu.nome}</h1>{menu.descricao&&<p>{menu.descricao}</p>}</div></div>
    </header>
    <div className="catalog-inner">
      <div className="catalog-meta">{(menu.pagamentos||[]).length>0&&<div><strong>Formas de pagamento</strong><div className="payment-chips">{menu.pagamentos.map(p=><span key={p}>{paymentLabels[p]}</span>)}</div></div>}{menu.contato&&<a className="catalog-contact" href={preview?undefined:'tel:+'+menu.contato}>Contato do restaurante</a>}{menu.cadastroClientes&&!preview&&<a className="catalog-button compact" href="#cadastro">Fazer cadastro</a>}</div>
      {activeDeals.length>0&&<section className="catalog-offers"><div><span>Ofertas disponíveis</span><h2>Promoções do dia</h2></div><button type="button" className="catalog-button compact" onClick={()=>setFilter('promocoes')}>Ver ofertas</button></section>}
      <div className="catalog-controls"><h2>Nosso cardápio</h2><input type="search" aria-label="Buscar no cardápio" placeholder="Buscar produto ou combo" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      <nav className="catalog-tabs" aria-label="Categorias">{tabs.map(([k,label])=><button key={k} type="button" aria-pressed={filter===k} className={filter===k?'selected':''} onClick={()=>setFilter(k)}>{label}</button>)}</nav>
      {combos.length>0&&<section className="catalog-section"><h2>Combos</h2><div className="food-grid">{combos.map(item=><FoodCard key={item.id} item={item} type="combo" promos={activeDeals} ms={ms}/>)}</div></section>}
      {categories.filter(c=>products.some(p=>p.categoria===c)).map(c=><section className="catalog-section" key={c}><h2>{c}</h2><div className="food-grid">{products.filter(p=>p.categoria===c).sort((a,b)=>Number(b.destaque)-Number(a.destaque)).map(item=><FoodCard key={item.id} item={item} type="produto" promos={activeDeals} ms={ms}/>)}</div></section>)}
      {!products.length&&!combos.length&&<section className="catalog-empty"><h3>Nenhum item encontrado</h3><p>Experimente outra categoria ou pesquisa.</p><button type="button" className="catalog-button compact" onClick={()=>{setSearch('');setFilter('todos')}}>Ver todos</button></section>}
      {menu.cadastroClientes&&!preview&&<PublicCustomerForm menu={menu}/>}
      <footer className="catalog-footer">{menu.nome} · Cardápio online por Tocou, Chegou{!preview&&<small>Preços e disponibilidade informados pelo restaurante. Não há cobrança pelo acesso ao cardápio.</small>}</footer>
    </div>
  </main>;
}
export function PublicMenu(){
  const {slug}=useParams(),valid=/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(slug||''),state=useDoc('cardapiosPublicos',valid?slug:null),ms=useMenuClock();
  const available=state.item?.publicado===true&&state.item?.planoAtivo===true&&state.item?.planoVenceEm?.toMillis?.()>ms;
  useEffect(()=>{document.title=available?state.item.nome+' · Cardápio digital':'Cardápio · Tocou, Chegou';return()=>{document.title='Tocou, Chegou'}},[available,state.item?.nome]);
  if(valid&&state.loading)return <main className="center"><div className="spinner"/><p>Carregando cardápio…</p></main>;
  if(!valid||state.error||!available)return <main className="center"><section className="panel blocked"><h1>Cardápio indisponível</h1><p>Este link não está ativo no momento. Consulte o restaurante.</p></section></main>;
  return <CatalogView menu={state.item}/>;
}
