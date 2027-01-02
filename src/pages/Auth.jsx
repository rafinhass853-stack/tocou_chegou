import React,{useState} from 'react';
import {login,reset,useAction} from '../services';
import {Notice,Field,Button} from '../components/UI';
import {Logo} from '../components/Logo';
import {maskDocument,maskPhone} from '../credentials';
export function Login({contexto='',slug=''}={}){
  const [identifier,setIdentifier]=useState(''),[password,setPassword]=useState(''),[forgot,setForgot]=useState(false);
  const action=useAction();
  const motoboy=(contexto==='motoboy'||contexto==='garcom')&&!forgot;
  const onIdentifier=value=>setIdentifier(motoboy?maskPhone(value):contexto==='estabelecimento'&&!forgot?maskDocument(value):value);
  return <main className="login-screen"><section className="login-hero"><div className="brand"><Logo/></div><div><span className="eyebrow">LOGÍSTICA URBANA</span><h1>Entregas organizadas.<br/>Operação conectada.</h1><p>Gerencie solicitações e acompanhe sua operação em um único lugar.</p></div><span className="hero-footer">Portal de gestão • São Carlos, SP</span></section>
    <section className="login-pane"><form className="login-form" onSubmit={e=>{e.preventDefault();action.run(()=>forgot?reset(identifier,contexto):login(identifier,password,contexto),forgot?'Se a conta existir, enviaremos as instruções de recuperação.':'Sessão iniciada.')}}>
      <span className="eyebrow dark">ACESSO SEGURO</span><h2>{forgot?'Recuperar acesso':'Bem-vindo'}</h2><p>{forgot?'Para contas com login por e-mail. Se seu acesso é por CPF/CNPJ ou telefone, solicite uma nova senha à administração.':contexto==='garcom'?'Garçom: entre só com seu telefone (com DDD) e sua senha, definidos pela sua loja.':contexto==='motoboy'?'Motoboy: entre só com seu telefone (com DDD) e sua senha.':contexto==='adm'?'Administração: entre com seu e-mail de acesso.':'Estabelecimento: entre pelo link da sua loja com seu CPF/CNPJ.'}</p>
      <Field label={forgot||contexto==='adm'?"E-mail":(contexto==='motoboy'||contexto==='garcom')?"Telefone (WhatsApp)":"CPF ou CNPJ"} required><input type={forgot||contexto==='adm'?"email":(contexto==='motoboy'||contexto==='garcom')?"tel":"text"} value={identifier} autoComplete={(contexto==='motoboy'||contexto==='garcom')&&!forgot?"tel":"username"} required onChange={e=>onIdentifier(e.target.value)} placeholder={forgot||contexto==='adm'?"voce@empresa.com":(contexto==='motoboy'||contexto==='garcom')?"(16) 99999-9999":"000.000.000-00"} autoCapitalize="none" spellCheck={false} inputMode={(contexto==='motoboy'||contexto==='garcom')&&!forgot?"tel":contexto==='estabelecimento'&&!forgot?"numeric":undefined}/></Field>
      {!forgot&&<Field label="Senha" required><input type="password" value={password} required autoComplete="current-password" onChange={e=>setPassword(e.target.value)}/></Field>}
      <Notice message={action.message}/><Button disabled={action.busy}>{action.busy?'Aguarde…':forgot?'Enviar instruções':'Entrar'}</Button>
      {contexto==='motoboy'&&!forgot&&<small>Esqueceu a senha? Peça uma nova à administração (motoboy da plataforma) ou à sua loja (entrega própria).</small>}
      {contexto==='garcom'&&!forgot&&<small>Esqueceu a senha? Peça uma nova à sua loja.</small>}
      {contexto!=='estabelecimento'&&contexto!=='motoboy'&&contexto!=='garcom'&&<button type="button" className="text-btn" onClick={()=>{setForgot(v=>!v);setIdentifier('');setPassword('');action.setMessage(null)}}>{forgot?'Voltar ao login':'Esqueci minha senha'}</button>}
      <small>Primeiro acesso? Solicite seu cadastro e sua senha à administração.</small>
    </form></section></main>
}
