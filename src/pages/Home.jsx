import React,{useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {collection,getDocs,limit,query,where} from 'firebase/firestore';
import {db} from '../firebase';
import {Logo} from '../components/Logo';
import {sortStores,sortOptions} from '../discovery';
import {promotionActive} from '../menuUtils';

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
  const hay=norm([menu.nome,menu.descricao,...(menu.resumoVitrine?.categoriasProdutos||(menu.produtos||[]).map(p=>p.categoria))].join(' '));
  const name=norm(menu.nome);
  for(const [label,,re] of RULES)if(re.test(name))return label;
  for(const [label,,re] of RULES)if(re.test(hay))return label;
  return 'Delivery';
}
const iconFor=label=>(RULES.find(([l])=>l===label)||[])[1]||'🛵';
// Cidade da loja: campo cidade publicado; senão deduz do slug (importações antigas).
const CITY_BY_SLUG=[['ribeirao-preto','Ribeirão Preto/SP'],['sao-carlos','São Carlos/SP'],['araraquara','Araraquara/SP'],['sao-simao','São Simão/SP']];
export function storeCity(menu){
  if(menu.cidade)return menu.cidade;
  const slug=menu.slug||'';
  if(slug==='tradicaogauchasc')return 'São Carlos/SP';
  for(const [key,label] of CITY_BY_SLUG)if(slug.endsWith('-'+key)||slug.includes('-'+key+'-'))return label;
  return 'São Carlos/SP';
}

// Vitrine: leitura única da projeção enxuta (vitrinePublica) com cache de
// 5 min na sessão — sem listener baixando o cardápio completo de cada loja
// e sem reler tudo a cada volta à página inicial. Fallback p/ a coleção
// antiga enquanto a migração não preencheu os resumos.
const VITRINE_CACHE='tc-vitrine-v1',VITRINE_TTL=5*60000;
function usePublishedMenus(){
  const [state,set]=useState({items:[],loading:true,error:''});
  useEffect(()=>{let alive=true;
    try{const c=JSON.parse(sessionStorage.getItem(VITRINE_CACHE)||'null');if(c&&Date.now()-c.em<VITRINE_TTL&&Array.isArray(c.items)){set({items:c.items,loading:false,error:''});return}}catch{}
    (async()=>{
      const flags=[where('publicado','==',true),where('vitrine','==',true),where('producaoAtiva','==',true),limit(500)];
      let snap=await getDocs(query(collection(db,'vitrinePublica'),where('completo','==',true),...flags));
      if(snap.empty)snap=await getDocs(query(collection(db,'cardapiosPublicos'),...flags));
      const items=snap.docs.map(d=>({...d.data(),slug:d.id}));
      try{sessionStorage.setItem(VITRINE_CACHE,JSON.stringify({em:Date.now(),items}))}catch{}
      if(alive)set({items,loading:false,error:''});
    })().catch(e=>alive&&set({items:[],loading:false,error:e.message}));
    return()=>{alive=false};
  },[]);
  return state;
}

export function Home(){
  const {items,loading,error}=usePublishedMenus();
  const [search,setSearch]=useState(''),[cat,setCat]=useState('Todas'),[city,setCity]=useState('Todas as cidades'),[sort,setSort]=useState('relevancia'),[soPromo,setSoPromo]=useState(false);
  useEffect(()=>{document.title='Tocou, Chegou · Delivery';return()=>{document.title='Tocou, Chegou'}},[]);
  const stores=useMemo(()=>items.filter(m=>m.producaoAtiva===true)
    .map(m=>({...m,categoria:storeCategory(m),cidadeLoja:storeCity(m),total:m.resumoVitrine?.totalProdutos??(m.produtos||[]).length,temPromo:(m.promocoes||[]).some(x=>promotionActive(x))}))
    .sort((a,b)=>b.total-a.total||a.nome.localeCompare(b.nome,'pt-BR')),[items]);
  const cats=useMemo(()=>['Todas',...[...new Set(stores.map(s=>s.categoria))].sort((a,b)=>a.localeCompare(b,'pt-BR'))],[stores]);
  const cities=useMemo(()=>{const counts={};for(const s of stores)counts[s.cidadeLoja]=(counts[s.cidadeLoja]||0)+1;return ['Todas as cidades',...Object.keys(counts).sort((a,b)=>counts[b]-counts[a]||a.localeCompare(b,'pt-BR'))].map(c=>({label:c,total:c==='Todas as cidades'?stores.length:counts[c]}))},[stores]);
  const q=norm(search);
  const shown=sortStores(stores.filter(s=>(city==='Todas as cidades'||s.cidadeLoja===city)&&(cat==='Todas'||s.categoria===cat)&&(!soPromo||s.temPromo)&&(!q||norm([s.nome,s.categoria,s.cidadeLoja,s.descricao,s.resumoVitrine?.buscaProdutos||(s.produtos||[]).map(p=>p.nome+' '+p.categoria).join(' ')].join(' ')).includes(q))),sort);
  return <main className="home">
    <header className="home-hero">
      <div className="home-top"><span className="home-brand"><Logo/></span><Link className="catalog-button compact" to="/cliente">Minha conta</Link></div>
      <h1>Pediu, tocou, chegou. 🛵</h1>
      <p>Cardápios com pedido direto no restaurante — sem mensalidade pra loja e pagamento direto pra ela.</p>
      <label className="home-search"><span aria-hidden="true">🔎</span><input type="search" aria-label="Buscar loja ou comida" placeholder="Buscar loja, pizza, açaí, lanche…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    </header>
    <nav className="home-cats home-cities" aria-label="Cidades">
      {cities.map(c=><button key={c.label} type="button" aria-pressed={city===c.label} className={city===c.label?'selected':''} onClick={()=>setCity(c.label)}>📍 {c.label} ({c.total})</button>)}
    </nav>
    <nav className="home-cats" aria-label="Categorias">
      {cats.map(c=><button key={c} type="button" aria-pressed={cat===c} className={cat===c?'selected':''} onClick={()=>setCat(c)}>{c==='Todas'?'✨ Todas':iconFor(c)+' '+c}</button>)}
    </nav>
    <div className="home-cats" role="group" aria-label="Ordenar e filtrar lojas">
      <label>Ordenar por <select aria-label="Ordenar lojas" value={sort} onChange={e=>setSort(e.target.value)}>{sortOptions.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
      <button type="button" aria-pressed={soPromo} className={soPromo?'selected':''} onClick={()=>setSoPromo(v=>!v)}>🏷️ Só com promoção ativa</button>
    </div>
    <section className="home-inner">
      <h2>{cat==='Todas'?(city==='Todas as cidades'?'Todas as lojas':'Lojas em '+city):cat+(city==='Todas as cidades'?'':' em '+city)} {shown.length>0&&<small>({shown.length})</small>}</h2><p role="status" aria-live="polite" className="muted">{loading?'Carregando lojas…':error?'Não foi possível carregar as lojas.':shown.length+' loja(s) encontrada(s) com os filtros atuais.'}</p>
      {loading&&<div className="home-state"><div className="spinner"/><p>Carregando lojas…</p></div>}
      {!loading&&error&&<div className="home-state"><p>Não consegui carregar as lojas agora.</p><button type="button" className="catalog-button compact" onClick={()=>window.location.reload()}>Tentar de novo</button></div>}
      {!loading&&!error&&!shown.length&&<div className="home-state"><p>Nenhuma loja encontrada{search?<> para “{search}”</>:''}.</p><button type="button" className="catalog-button compact" onClick={()=>{setSearch('');setCat('Todas');setCity('Todas as cidades');setSoPromo(false)}}>Ver todas</button></div>}
      <div className="store-grid">
        {shown.map(s=><Link key={s.slug} className="store-card" to={'/cardapio/'+s.slug}>
          {s.capaUrl?<img className="store-cover" loading="lazy" decoding="async" alt="" src={s.capaUrl}/>:<div className="store-cover store-cover-fallback" aria-hidden="true">{iconFor(s.categoria)}</div>}
          <div className="store-body">
            {s.logoUrl?<img className="store-logo" loading="lazy" alt="" src={s.logoUrl}/>:<span className="store-logo store-logo-fallback" aria-hidden="true">{(s.nome||'L').trim().slice(0,2).toUpperCase()}</span>}
            <div className="store-text"><h3>{s.nome}</h3><p>{iconFor(s.categoria)} {s.categoria} · {s.cidadeLoja}{s.total?<> · {s.total} itens</>:null}{s.avaliacaoTotal>0?<> · ★ {s.avaliacaoMedia} ({s.avaliacaoTotal})</>:null}</p>{s.temPromo&&<small>🏷️ Promoção ativa hoje</small>}{s.descricao&&<small>{s.descricao}</small>}</div>
            <span className="store-go" aria-hidden="true">›</span>
          </div>
        </Link>)}
      </div>
      <footer className="home-footer">Tocou, Chegou · Cardápio grátis para restaurantes.</footer>
    </section>
  </main>;
}
