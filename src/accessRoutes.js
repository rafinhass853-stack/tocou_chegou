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
// Contexto de sessão (instância Firebase própria) de cada área: cada papel
// tem login independente no mesmo navegador. Cardápio público usa a sessão
// do cliente (pedido logado); vitrine usa o contexto público, sem papel.
export function sessionContextForPath(pathname){
  const path=String(pathname||'').replace(/\/+$/,'')||'/';
  if(path===ADMIN_LOGIN_PATH||path==='/admin'||path.startsWith('/admin/'))return 'adm';
  if(path==='/loja'||path.startsWith('/loja/')||/^\/entrar\/[^/]+$/.test(path))return 'estabelecimento';
  if(path==='/motoboy'||path.startsWith('/motoboy/'))return 'motoboy';
  if(path==='/garcom'||path.startsWith('/garcom/'))return 'garcom';
  if(path==='/cliente'||path.startsWith('/cliente/')||path.startsWith('/cardapio/'))return 'cliente';
  return 'publico';
}
// Ao sair, cada papel volta para a SUA tela de login (loja pelo slug dela,
// ADM pelo portal secreto), nunca para a vitrine pública.
export function logoutPathForAccess(access,storeSlug){
  if(access?.papel==='adm')return ADMIN_LOGIN_PATH;
  if(access?.papel==='estabelecimento'&&SLUG.test(storeSlug||''))return storeLoginPath(storeSlug);
  if(access?.papel==='motoboy'||access?.papel==='motoboy_proprio')return '/motoboy';
  if(access?.papel==='garcom')return '/garcom';
  if(access?.papel==='cliente')return '/cliente';
  return '/';
}
// Nome de quem está logado para exibição no painel: nome gravado em
// acessos/{uid}; se estiver genérico ("Administrador"), cai para o
// displayName da conta e depois para o nome derivado do e-mail
// (rafael@... -> "Rafael"). O papel interno não muda.
const GENERIC_NAMES=new Set(['administrador','administradora','adm','administração','usuario','usuário']);
export function personNameForAccess(access,user){
  const nome=String(access?.nome||'').trim();
  if(nome&&!GENERIC_NAMES.has(nome.toLowerCase()))return nome;
  const displayName=String(user?.displayName||'').trim();
  if(displayName)return displayName;
  const local=String(access?.email||user?.email||'').trim().toLowerCase().split('@')[0].replace(/[._-]+/g,' ').trim();
  if(local)return local.split(' ').filter(Boolean).map(w=>w[0].toUpperCase()+w.slice(1)).join(' ');
  return nome||'Usuário';
}
