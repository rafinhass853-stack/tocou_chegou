// Intenção "online" do motoboy: sobrevive a refresh/reabrir o PWA.
// A presença no servidor expira em 2 min sem heartbeat (presenceFresh),
// então fechar de verdade não deixa motoboy fantasma recebendo oferta;
// ao reabrir dentro da janela, o app retoma online e volta a publicar.
export const ONLINE_MAX_AGE_MS=12*60*60*1000;
export const onlineKey=uid=>'tc-motoboy-online-'+uid;
export function saveOnlineIntent(storage,uid,sharing,now=Date.now()){
  try{storage.setItem(onlineKey(uid),JSON.stringify({online:true,sharing:!!sharing,em:now}))}catch{}
}
export function clearOnlineIntent(storage,uid){
  try{storage.removeItem(onlineKey(uid))}catch{}
}
export function readOnlineIntent(storage,uid,now=Date.now()){
  try{
    const v=JSON.parse(storage.getItem(onlineKey(uid))||'null');
    if(!v?.online||!Number.isFinite(v.em)||now-v.em>ONLINE_MAX_AGE_MS)return null;
    return {online:true,sharing:!!v.sharing,em:v.em};
  }catch{return null}
}
