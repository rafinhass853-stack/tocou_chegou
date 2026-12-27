import React,{useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {collection,limit,onSnapshot,query,where} from 'firebase/firestore';
import {db} from '../firebase';

const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
// Categoria da loja: usa categoriaLoja quando publicada; senão deduz do nome/descrição/categorias dos produtos.
const RULES=[
  ['Pizzas','🍕',/pizza|pizzaria/],
  ['Lanches','🍔',/lanche|burger|hamburg|bauru|hot ?dog|sanduiche/],
  ['Açaí e sorvetes','🍦',/acai|sorvet|gelato|bombaboo/],
  ['Doces e bolos','🍰',/doce|bolo|brownie|torta|moussecake|confeitaria|glace/],
  ['Japonês','🍣',/sushi|japones|temaki/],
  ['Pastéis','🥟',/pastel/],
  ['Adega e bebidas','🍻',/adega|bebida|cerveja|vinho|conveniencia/],
  ['Massas','🍝',/massa|pasta|macarrao/],
  ['Árabe','🧆',/arabe|esfiha|habib|kibe/],
  ['Restaurante','🍽️',/restaurante|rotisseria|marmita|familia|almoco|comida/],
];
export function storeCategory(menu){
  if(menu.categoriaLoja)return menu.categoriaLoja;
  const hay=norm([menu.nome,menu.descricao,...(menu.produtos||[]).map(p=>p.categoria)].join(' '));
  const name=norm(menu.nome);
  for(const [label,,re] of RULES)if(re.test(name))return label;
  for(const [label,,re] of RULES)if(re.test(hay))return label;
  return 'Delivery';
}
const iconFor=label=>(RULES.find(([l])=>l===label)||[])[1]||'🛵';

function usePublishedMenus(){
  const [state,set]=useState({items:[],loading:true,error:''});
  useEffect(()=>onSnapshot(
    query(collection(db,'cardapiosPublicos'),where('publicado','==',true),limit(200)),
    s=>set({items:s.docs.map(d=>({...d.data(),slug:d.id})),loading:false,error:''}),
    e=>set({items:[],loading:false,error:e.message})
  ),[]);
  return state;
}

export function Home(){
  const {items,loading,error}=usePublishedMenus();
  const [search,setSearch]=useState(''),[cat,setCat]=useState('Todas');
  useEffect(()=>{document.title='Tocou, Chegou · Delivery em São Carlos';return()=>{document.title='Tocou, Chegou'}},[]);
  const stores=useMemo(()=>items
    .map(m=>({...m,categoria:storeCategory(m),total:(m.produtos||[]).length}))
    .sort((a,b)=>b.total-a.total||a.nome.localeCompare(b.nome,'pt-BR')),[items]);
  const cats=useMemo(()=>['Todas',...[...new Set(stores.map(s=>s.categoria))].sort((a,b)=>a.localeCompare(b,'pt-BR'))],[stores]);
  const q=norm(search);
  const shown=stores.filter(s=>(cat==='Todas'||s.categoria===cat)&&(!q||norm([s.nome,s.categoria,s.descricao,...(s.produtos||[]).map(p=>p.nome+' '+p.categoria)].join(' ')).includes(q)));
  return <main className="home">
    <header className="home-hero">
      <div className="home-top"><span className="home-brand"><span className="brandmark">TC</span> Tocou, Chegou</span><Link className="home-login" to="/entrar">Sou restaurante / ADM</Link></div>
      <h1>Pediu, tocou, chegou. 🛵</h1>
      <p>Cardápios de São Carlos/SP com pedido direto no restaurante — sem mensalidade pra loja e pagamento direto pra ela.</p>
      <label className="home-search"><span aria-hidden="true">🔎</span><input type="search" aria-label="Buscar loja ou comida" placeholder="Buscar loja, pizza, açaí, lanche…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    </header>
    <nav className="home-cats" aria-label="Categorias">
      {cats.map(c=><button key={c} type="button" aria-pressed={cat===c} className={cat===c?'selected':''} onClick={()=>setCat(c)}>{c==='Todas'?'✨ Todas':iconFor(c)+' '+c}</button>)}
    </nav>
    <section className="home-inner">
      <h2>{cat==='Todas'?'Lojas em São Carlos':cat} {shown.length>0&&<small>({shown.length})</small>}</h2>
      {loading&&<div className="home-state"><div className="spinner"/><p>Carregando lojas…</p></div>}
      {!loading&&error&&<div className="home-state"><p>Não consegui carregar as lojas agora.</p><button type="button" className="catalog-button compact" onClick={()=>window.location.reload()}>Tentar de novo</button></div>}
      {!loading&&!error&&!shown.length&&<div className="home-state"><p>Nenhuma loja encontrada{search?<> para “{search}”</>:''}.</p><button type="button" className="catalog-button compact" onClick={()=>{setSearch('');setCat('Todas')}}>Ver todas</button></div>}
      <div className="store-grid">
        {shown.map(s=><Link key={s.slug} className="store-card" to={'/cardapio/'+s.slug}>
          {s.capaUrl?<img className="store-cover" loading="lazy" decoding="async" alt="" src={s.capaUrl}/>:<div className="store-cover store-cover-fallback" aria-hidden="true">{iconFor(s.categoria)}</div>}
          <div className="store-body">
            {s.logoUrl?<img className="store-logo" loading="lazy" alt="" src={s.logoUrl}/>:<span className="store-logo store-logo-fallback" aria-hidden="true">{(s.nome||'L').trim().slice(0,2).toUpperCase()}</span>}
            <div className="store-text"><h3>{s.nome}</h3><p>{iconFor(s.categoria)} {s.categoria} · São Carlos/SP{s.total?<> · {s.total} itens</>:null}</p>{s.descricao&&<small>{s.descricao}</small>}</div>
            <span className="store-go" aria-hidden="true">›</span>
          </div>
        </Link>)}
      </div>
      <footer className="home-footer">Tocou, Chegou · Cardápio grátis para restaurantes de São Carlos/SP.<br/><Link to="/entrar">Área do restaurante e administração</Link></footer>
    </section>
  </main>;
}
