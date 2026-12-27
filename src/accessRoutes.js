export const ADMIN_LOGIN_PATH='/portalsecretoadm';
const SLUG=/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
export function loginContextForPath(pathname){
  const path=String(pathname||'').replace(/\/+$/,'')||'/';
  if(path===ADMIN_LOGIN_PATH)return {tipo:'adm'};
  const m=path.match(/^\/entrar\/([^/]+)$/);
  if(m&&SLUG.test(m[1]))return {tipo:'estabelecimento',slug:m[1]};
  return null;
}
export function canUseLoginContext(context,access,storeSlug){
  if(!context||!access||access.ativo!==true)return false;
  if(context.tipo==='adm')return access.papel==='adm';
  return access.papel==='estabelecimento'&&storeSlug===context.slug;
}
export const storeLoginPath=slug=>'/entrar/'+slug;
