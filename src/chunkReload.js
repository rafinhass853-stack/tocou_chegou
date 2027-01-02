// Após um deploy, uma aba antiga pode pedir um chunk lazy que já saiu do
// ar (hash novo). Recarregar uma única vez busca o index.html atual; se
// falhar de novo, o erro sobe para o ErrorBoundary em vez de loop.
export const CHUNK_RELOAD_KEY='tc-chunk-reload';
export function shouldReloadForChunkError(storage){
  try{
    if(storage.getItem(CHUNK_RELOAD_KEY))return false;
    storage.setItem(CHUNK_RELOAD_KEY,'1');
    return true;
  }catch{return false}
}
export function clearChunkReloadFlag(storage){
  try{storage.removeItem(CHUNK_RELOAD_KEY)}catch{}
}
