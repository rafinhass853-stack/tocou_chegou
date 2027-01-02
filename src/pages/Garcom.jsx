import React,{useEffect,useState} from 'react';
import {useSession,logout,call} from '../services';
import {Login} from './Auth';
import {FloorTables} from './Mesas';
import {Logo} from '../components/Logo';
import {Button} from '../components/UI';

// Tela do garçom (tablet/celular): sessão própria, vinculada a uma loja.
// Vê as mesas, abre comanda pelo número e lança itens do cardápio.
export function Garcom(){
  const {user,access,loading,error}=useSession('garcom');
  const [storeName,setStoreName]=useState('');useEffect(()=>{if(access?.papel==='garcom')call('obterSalaoGarcom',{}).then(r=>setStoreName(r.store?.nome||'')).catch(()=>{})},[access?.papel]);
  if(loading)return <main className="center"><div className="spinner"/><p>Verificando acesso…</p></main>;
  if(!user)return <Login contexto="garcom"/>;
  if(!access||access.ativo!==true||access.papel!=='garcom')return <main className="center"><section className="panel blocked"><h1>Acesso não habilitado</h1><p>{error||'Seu cadastro de garçom precisa ser vinculado ou reativado pela loja.'}</p><Button onClick={()=>logout('garcom')}>Sair</Button></section></main>;
  return <main className="garcom-shell">
    <header className="garcom-head"><Logo sub="Garçom"/><div><strong>{access.nome||'Garçom'}</strong><small>{storeName||'Sua loja'} · salão presencial</small></div><span className="top-spacer"/><Button secondary onClick={()=>logout('garcom')}>Sair</Button></header>
    <section className="content garcom-content">
      <header className="page-header"><div><h1>Mesas</h1><p>Toque na mesa, abra a comanda e lance os itens pelo cardápio.</p></div></header>
      <FloorTables storeId={access.estabelecimentoId} garcom/>
    </section>
  </main>;
}
