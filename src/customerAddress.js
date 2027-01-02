// Endereço do cliente: estruturado + coordenadas do Google Places.
// Preencher ao logar sem apagar o que a pessoa já digitou no checkout.
export const emptyAddress=()=>({texto:'',numero:'',complemento:'',bairro:'',cidade:'',uf:'',cep:'',lat:null,lng:null});
export function normalizeAddress(e){
  if(!e)return emptyAddress();
  const lat=e.lat!=null&&Number.isFinite(Number(e.lat))?Number(e.lat):null;
  const lng=e.lng!=null&&Number.isFinite(Number(e.lng))?Number(e.lng):null;
  return {texto:e.texto||e.logradouro||e.completo||'',numero:e.numero||'',complemento:e.complemento||'',bairro:e.bairro||'',cidade:e.cidade||'',uf:e.uf||'',cep:e.cep||'',lat,lng};
}
export const hasCoords=a=>a?.lat!=null&&a?.lng!=null;
// Mescla o endereço salvo nos campos: só preenche campo vazio; se o texto
// digitado é o mesmo do salvo, aproveita as coordenadas salvas.
export function mergeSavedAddress(current,savedRaw){
  const cur=normalizeAddress(current),saved=normalizeAddress(savedRaw);
  if(!saved.texto)return cur;
  const out={...cur};
  for(const k of ['texto','numero','complemento','bairro','cidade','uf','cep'])if(!out[k])out[k]=saved[k];
  if(!hasCoords(out)&&hasCoords(saved)&&(!cur.texto||cur.texto===saved.texto)){out.lat=saved.lat;out.lng=saved.lng}
  return out;
}
export function addressFromPlace(sel,current){
  const cur=normalizeAddress(current);
  return {...cur,texto:sel.endereco||cur.texto,bairro:sel.bairro||cur.bairro,cidade:sel.cidade||cur.cidade,uf:sel.uf||cur.uf,cep:sel.cep||cur.cep,numero:cur.numero||sel.numero||'',lat:sel.lat??null,lng:sel.lng??null};
}
