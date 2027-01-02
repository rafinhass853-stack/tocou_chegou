// Fase 6 — diferenciais sem custo: descoberta, compartilhamento e carrinho.
// Funções puras, sem dado fictício e sem tocar em pagamento/taxas.
export const sortOptions=[
  ['relevancia','Mais relevantes'],
  ['avaliacao','Melhor avaliadas'],
  ['itens','Mais itens no cardápio'],
  ['nome','Nome (A–Z)'],
];
const byName=(a,b)=>String(a.nome||'').localeCompare(String(b.nome||''),'pt-BR');
export function sortStores(stores,mode='relevancia'){
  const list=[...(stores||[])];
  if(mode==='avaliacao')return list.sort((a,b)=>
    (Number(b.avaliacaoTotal||0)>0)-(Number(a.avaliacaoTotal||0)>0)||
    Number(b.avaliacaoMedia||0)-Number(a.avaliacaoMedia||0)||
    Number(b.avaliacaoTotal||0)-Number(a.avaliacaoTotal||0)||byName(a,b));
  if(mode==='itens')return list.sort((a,b)=>Number(b.total||0)-Number(a.total||0)||byName(a,b));
  if(mode==='nome')return list.sort(byName);
  return list.sort((a,b)=>Number(b.total||0)-Number(a.total||0)||byName(a,b));
}
export function sharePayload(menu,url){
  const nome=String(menu?.nome||'Tocou, Chegou').trim();
  return {title:nome+' · Cardápio digital',text:'Veja o cardápio de '+nome+' no Tocou, Chegou e peça online:',url:String(url||'')};
}
// Carrinho salvo no aparelho só vale se o item ainda existe e não esgotou;
// quantidade limitada e adicionais conferidos contra o cardápio atual.
export function sanitizeCart(cart,menu){
  const produtos=new Map((menu?.produtos||[]).map(p=>[p.id,p]));
  const combos=new Map((menu?.combos||[]).map(p=>[p.id,p]));
  const out={};let removidos=0;
  for(const [key,x] of Object.entries(cart&&typeof cart==='object'?cart:{})){
    const tipo=x?.tipo==='combo'?'combo':'produto';
    const item=(tipo==='combo'?combos:produtos).get(x?.id);
    const q=Math.floor(Number(x?.quantidade||0));
    if(!item||item.esgotado||!(q>0)){removidos++;continue}
    const validos=new Set((item.adicionais||[]).map(a=>a.id));
    out[tipo+':'+item.id]={tipo,id:item.id,nome:item.nome,quantidade:Math.min(50,q),
      adicionais:(Array.isArray(x.adicionais)?x.adicionais:[]).filter(id=>validos.has(id)),
      observacao:String(x.observacao||'').slice(0,200)};
    if(key!==tipo+':'+item.id)removidos++;
  }
  return {cart:out,removidos};
}
