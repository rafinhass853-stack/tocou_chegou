import {useEffect,useRef,useState} from 'react';
import {onAuthStateChanged,signInWithEmailAndPassword,signOut,sendPasswordResetEmail} from 'firebase/auth';
import {collection,doc,limit,onSnapshot,orderBy,query,where} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {firebaseContext} from './firebase';
import {sessionContextForPath} from './accessRoutes';
// Contexto de sessão do papel da rota atual (instância Firebase própria):
// token de ADM nunca vai em chamada de motoboy/loja/cliente e vice-versa.
const routeContext=()=>sessionContextForPath(typeof location!=='undefined'?location.pathname:'/');
const ctx=name=>firebaseContext(name||routeContext());
import {loginIdentifier,courierLoginIdentifier,waiterLoginIdentifier,normalizePhoneBR} from './credentials';
const firebaseMessages={'permission-denied':'Você não tem permissão para realizar esta operação.','unauthenticated':'Sua sessão expirou. Entre novamente para continuar.','failed-precondition':'A operação não pode ser concluída neste momento. Revise os dados e tente novamente.','already-exists':'Este registro já existe. Confira os dados informados.','not-found':'Registro não encontrado ou já removido.','deadline-exceeded':'A operação demorou mais que o esperado. Tente novamente.','unavailable':'Serviço temporariamente indisponível. Verifique sua conexão e tente novamente.','internal':'Falha de comunicação com o servidor. Atualize a página (Ctrl+F5) e tente novamente; se persistir, avise a administração.'};
export function friendlyError(error,fallback='Não foi possível concluir a operação.'){
  if(!error)return fallback;
  if(error.code==='auth/network-request-failed')return 'Sem conexão. Verifique sua internet e tente novamente.';
  if(error.code==='auth/too-many-requests')return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
  const code=String(error.code||'').replace(/^functions\//,'');
  // Mensagem específica do servidor (loja fechada, endereço, limite) não
  // pode virar erro genérico: é ela que diz ao cliente o que corrigir.
  const serverMessage=String(error.message||'').trim();
  if(['failed-precondition','invalid-argument','resource-exhausted','not-found','already-exists'].includes(code)&&serverMessage&&serverMessage!==code)return serverMessage;
  return firebaseMessages[code]||error.message||fallback;
}
// When ADM opens a store screen, store-scoped calls carry that store id; backend only honors it for ADM.
let admStoreId=null;export const setAdmStoreId=id=>{admStoreId=id||null};
const storeOps=new Set(['solicitarEntrega','confirmarEntrega','salvarCardapio','despublicarCardapio','enviarFotoCardapio','excluirFotoCardapio','salvarClienteCardapio','excluirClienteCardapio','atualizarPedido','salvarEntregaPropria','salvarMinhaLoja','cadastrarMotoboyProprio','alterarMotoboyProprio','atribuirMotoboyProprio','iniciarConexaoMercadoPago','verificarConexaoMercadoPago','desconectarMercadoPago','rastrearEntregaLoja','salvarCupom','excluirCupom','salvarConfigMesas','salvarMesa','cadastrarGarcom','alterarGarcom','abrirComandaMesa','lancarItensMesa','atualizarPedidoMesa','cancelarLancamentoMesa','pedirContaMesa','fecharComandaMesa','cancelarComandaMesa']);
export const call=async(name,data={})=>{try{const payload=routeContext()==='adm'&&admStoreId&&storeOps.has(name)?{...data,estabelecimentoId:admStoreId}:data;return (await httpsCallable(ctx().functions,name)(payload)).data}catch(error){throw Error(friendlyError(error))}};
export const login=async(identifier,password,contexto)=>{
  if(contexto==='garcom'){
    const phone=normalizePhoneBR(identifier);
    if(!phone)throw Error('Informe seu telefone com DDD, ex.: (16) 99999-9999.');
    try{return await signInWithEmailAndPassword(ctx(contexto).auth,await waiterLoginIdentifier(phone),password)}
    catch(e){if(e.code==='auth/network-request-failed'||e.code==='auth/too-many-requests')throw Error(friendlyError(e));throw Error('Telefone ou senha inválidos. Confira os dados ou procure sua loja.')}
  }
  if(contexto==='motoboy'){
    // Só telefone + senha. Conta antiga por e-mail é migrada no servidor
    // (mesmo UID/senha) e a tentativa se repete uma vez; o erro é sempre
    // genérico, sem dizer se o telefone existe.
    const phone=normalizePhoneBR(identifier);
    if(!phone)throw Error('Informe seu telefone com DDD, ex.: (16) 99999-9999.');
    const email=await courierLoginIdentifier(phone);
    try{return await signInWithEmailAndPassword(ctx(contexto).auth,email,password)}
    catch(e){
      if(e.code==='auth/network-request-failed'||e.code==='auth/too-many-requests')throw Error(friendlyError(e));
      try{await httpsCallable(ctx(contexto).functions,'prepararLoginMotoboy')({telefone:phone})}catch{}
      try{return await signInWithEmailAndPassword(ctx(contexto).auth,email,password)}
      catch(e2){if(e2.code==='auth/network-request-failed'||e2.code==='auth/too-many-requests')throw Error(friendlyError(e2));throw Error('Telefone ou senha inválidos. Confira os dados ou procure a administração.')}
    }
  }
  const email=await loginIdentifier(identifier);
  try{return await signInWithEmailAndPassword(ctx(contexto).auth,email,password)}
  catch(e){if(e.code==='auth/network-request-failed'||e.code==='auth/too-many-requests')throw Error(friendlyError(e));throw Error('Login ou senha inválidos. Confira os dados ou procure a administração.')}
};
export const logout=async contexto=>{try{await httpsCallable(ctx(contexto).functions,'removerPushToken')({})}catch{}return signOut(ctx(contexto).auth)};
export const reset=(email,contexto)=>sendPasswordResetEmail(ctx(contexto).auth,email.trim().toLowerCase());
export const brl=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format((Number(v)||0)/100);
export const date=v=>v?.toDate?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(v.toDate()):'—';
export const statusLabel={cotacao_pendente:'Aguardando cotação',cotada:'Cotação disponível',aguardando_motoboy:'Aguardando motoboy',aceita:'Aceita',coletada:'Coletada',em_transporte:'Em transporte',entregue:'Entregue',cancelada:'Cancelada'};
export function useSession(contexto){
  const contextoSessao=contexto||routeContext();
  const [state,set]=useState({loading:true});
  useEffect(()=>{let stop=()=>{},generation=0;const unsub=onAuthStateChanged(ctx(contextoSessao).auth,user=>{
    stop();const g=++generation;
    if(!user){set({loading:false,user:null});return}
    set({loading:true,user});
    stop=onSnapshot(doc(ctx(contextoSessao).db,'acessos',user.uid),async snap=>{
      if(g!==generation)return;
      const access=snap.data()||null;
      try{
        if(access?.senhaRedefinidaEmSeg!=null||access?.loginEmail){
          const token=await user.getIdTokenResult();
          if(g!==generation)return;
          if((access.loginEmail&&token.claims.email!==access.loginEmail)||Date.parse(token.authTime)/1000<access.senhaRedefinidaEmSeg){set({loading:false,user,access:null,error:'Sua senha foi redefinida. Entre novamente.'});return}
        }
        if(access?.papel==='adm'){
          const token=await user.getIdTokenResult(true);
          if(g!==generation)return;
          set({loading:false,user,access:token.claims.admin===true?access:null});
        }else set({loading:false,user,access});
      }catch(e){if(g===generation)set({loading:false,user,error:e.message})}
    },e=>{if(g===generation)set({loading:false,user,error:e.message})});
  },e=>set({loading:false,error:e.message}));return()=>{generation++;stop();unsub()}},[contextoSessao]);
  return state;
}
export function useRecords(name,field='',value='',sort='criadoEm',size=100,enabled=true,contexto){
  const contextoSessao=contexto||routeContext();
  const [state,set]=useState({items:[],loading:true,error:'',truncated:false,hasMore:false});
  useEffect(()=>{
    if(!enabled){set({items:[],loading:false,error:'',truncated:false,hasMore:false});return;}
    set({items:[],loading:true,error:'',truncated:false,hasMore:false});
    const rules=[];if(field)rules.push(where(field,'==',value));if(sort)rules.push(orderBy(sort,'desc'));rules.push(limit(size));
    return onSnapshot(query(collection(ctx(contextoSessao).db,name),...rules),s=>set({items:s.docs.map(d=>({...d.data(),id:d.id})),loading:false,error:'',truncated:s.size>=size,hasMore:s.size>=size}),e=>set(old=>({...old,loading:false,error:e.message})));
  },[name,field,value,sort,size,enabled,contextoSessao]);
  return state;
}
export function useDoc(name,id,contexto){
  const contextoSessao=contexto||routeContext();
  const [state,set]=useState({item:null,loading:true,error:''});
  useEffect(()=>{set({item:null,loading:true,error:''});if(!id)return;return onSnapshot(doc(ctx(contextoSessao).db,name,id),s=>set({item:s.exists()?{...s.data(),id:s.id}:null,loading:false,error:''}),e=>set({item:null,loading:false,error:e.message}))},[name,id,contextoSessao]);return state;
}
export function useAction(){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(null),lock=useRef(false);
  const run=async(fn,success='Operação concluída.')=>{if(lock.current)return;lock.current=true;setBusy(true);setMessage(null);try{const result=await fn();setMessage({text:result?.mensagem||success,error:!!result?.pendente});return result}catch(e){setMessage({text:friendlyError(e),error:true});return undefined}finally{lock.current=false;setBusy(false)}};
  return {busy,message,run,setMessage};
}
