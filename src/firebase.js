import {initializeApp} from "firebase/app";
import {initializeAuth,browserLocalPersistence,connectAuthEmulator} from "firebase/auth";
import {getFirestore,connectFirestoreEmulator} from "firebase/firestore";
import {getStorage} from "firebase/storage";
import {getFunctions,connectFunctionsEmulator} from "firebase/functions";

// Sessões distintas por papel no mesmo navegador: cada contexto (adm,
// estabelecimento, motoboy, cliente, publico) tem sua própria instância
// Firebase App nomeada, com persistência de Auth separada (a chave de
// persistência inclui o nome do app). Assim, estar logado como ADM não
// bloqueia o login de motoboy/loja/cliente, sair de um papel não derruba
// os outros e cada chamada usa o token do papel certo.
// O contexto "adm" usa o app padrão (sem nome) para preservar a sessão
// ADM já existente; os demais contextos começam deslogados uma única vez.
const emulator=import.meta.env.DEV&&import.meta.env.VITE_USE_EMULATORS==='true';
const options={apiKey:"AIzaSyDWUUPZNWc6yRvC6YRcPDvUacB5rQ8wu5g",authDomain:"tocouchegou.firebaseapp.com",projectId:"tocouchegou",storageBucket:"tocouchegou.firebasestorage.app",messagingSenderId:"785146905284",appId:"1:785146905284:web:0e05b6ab97eebc38be7f91"};
const appOptions=emulator?{...options,projectId:"demo-tocou-chegou",authDomain:"demo-tocou-chegou.firebaseapp.com"}:options;

function createContext(name){
  const app=name==='adm'?initializeApp(appOptions):initializeApp(appOptions,'tc-'+name);
  const auth=initializeAuth(app,{persistence:browserLocalPersistence});
  const db=getFirestore(app);
  const storage=getStorage(app);
  const functions=getFunctions(app,"us-central1");
  if(emulator){
    connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
    connectFirestoreEmulator(db,'127.0.0.1',8080);
    connectFunctionsEmulator(functions,'127.0.0.1',5001);
  }
  return {name,app,auth,db,storage,functions};
}

const contexts={};
export function firebaseContext(name){
  const key=['adm','estabelecimento','motoboy','cliente','garcom','publico'].includes(name)?name:'publico';
  if(!contexts[key])contexts[key]=createContext(key);
  return contexts[key];
}

// Compatibilidade: exports antigos apontam para o contexto público
// (sem sessão de papel). Código de papel deve usar firebaseContext().
const publico=firebaseContext('publico');
export const auth=publico.auth;
export const db=publico.db;
export const storage=publico.storage;
export const functions=publico.functions;
