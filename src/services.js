import {useEffect,useState} from 'react';
import {onAuthStateChanged,signInWithEmailAndPassword,signOut,sendPasswordResetEmail} from 'firebase/auth';
import {collection,doc,limit,onSnapshot,orderBy,query,where} from 'firebase/firestore';
import {httpsCallable} from 'firebase/functions';
import {auth,db,functions} from './firebase';
export const call=async(name,data={})=>(await httpsCallable(functions,name)(data)).data;
export const login=(email,password)=>signInWithEmailAndPassword(auth,email.trim().toLowerCase(),password);
export const logout=()=>signOut(auth);
export const reset=email=>sendPasswordResetEmail(auth,email.trim().toLowerCase());
export const brl=v=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format((Number(v)||0)/100);
export const date=v=>v?.toDate?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(v.toDate()):'—';
export const statusLabel={cotacao_pendente:'Aguardando cotação',cotada:'Cotação disponível',aguardando_motoboy:'Aguardando motoboy',aceita:'Aceita',coletada:'Coletada',em_transporte:'Em transporte',entregue:'Entregue',cancelada:'Cancelada'};
export function useSession(){
  const [state,set]=useState({loading:true});
  useEffect(()=>{let stop=()=>{},generation=0;const unsub=onAuthStateChanged(auth,user=>{
    stop();const g=++generation;
    if(!user){set({loading:false,user:null});return}
    set({loading:true,user});
    stop=onSnapshot(doc(db,'acessos',user.uid),async snap=>{
      if(g!==generation)return;
      const access=snap.data()||null;
      try{
        if(access?.papel==='adm'){
          const token=await user.getIdTokenResult(true);
          if(g!==generation)return;
          set({loading:false,user,access:token.claims.admin===true?access:null});
        }else set({loading:false,user,access});
      }catch(e){if(g===generation)set({loading:false,user,error:e.message})}
    },e=>{if(g===generation)set({loading:false,user,error:e.message})});
  },e=>set({loading:false,error:e.message}));return()=>{generation++;stop();unsub()}},[]);
  return state;
}
export function useRecords(name,field='',value='',sort='criadoEm',size=100){
  const [state,set]=useState({items:[],loading:true,error:''});
  useEffect(()=>{
    set({items:[],loading:true,error:''});
    const rules=[];if(field)rules.push(where(field,'==',value));if(sort)rules.push(orderBy(sort,'desc'));rules.push(limit(size));
    return onSnapshot(query(collection(db,name),...rules),s=>set({items:s.docs.map(d=>({...d.data(),id:d.id})),loading:false,error:''}),e=>set({items:[],loading:false,error:e.message}));
  },[name,field,value,sort,size]);
  return state;
}
export function useDoc(name,id){
  const [state,set]=useState({item:null,loading:true,error:''});
  useEffect(()=>{set({item:null,loading:true,error:''});if(!id)return;return onSnapshot(doc(db,name,id),s=>set({item:s.exists()?{...s.data(),id:s.id}:null,loading:false,error:''}),e=>set({item:null,loading:false,error:e.message}))},[name,id]);return state;
}
export function useAction(){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(null);
  const run=async(fn,success='Operação concluída.')=>{if(busy)return;setBusy(true);setMessage(null);try{const result=await fn();setMessage({text:result?.mensagem||success,error:!!result?.pendente});return result}catch(e){setMessage({text:e?.message||'Não foi possível concluir.',error:true});return undefined}finally{setBusy(false)}};
  return {busy,message,run,setMessage};
}
