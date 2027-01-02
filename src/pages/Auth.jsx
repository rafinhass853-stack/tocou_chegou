import React,{useState} from 'react';
import {login,reset,useAction} from '../services';
import {Notice,Field,Button} from '../components/UI';
import {Logo} from '../components/Logo';
export function Login({contexto='',slug=''}={}){
  const [identifier,setIdentifier]=useState(''),[password,setPassword]=useState(''),[forgot,setForgot]=useState(false);
  const action=useAction();
  return <main className="login-screen"><section className="login-hero"><div className="brand"><Logo/></div><div><span className="eyebrow">LOGÍSTICA URBANA</span><h1>Entregas organizadas.<br/>Operação conectada.</h1><p>Gerencie solicitações e acompanhe sua operação em um único lugar.</p></div><span className="hero-footer">Portal de gestão • São Carlos, SP</span></section>
    <section className="login-pane"><form className="login-form" onSubmit={e=>{e.preventDefault();action.run(()=>forgot?reset(identifier,contexto):login(identifier,password,contexto),forgot?'Se a conta existir, enviaremos as instruções de recuperação.':'Sessão iniciada.')}}>
      <span className="eyebrow dark">ACESSO SEGURO</span><h2>{forgot?'Recuperar acesso':'Bem-vindo'}</h2><p>{forgot?'Para contas com login por e-mail. Se seu acesso é por CPF/CNPJ, solicite uma nova senha à administração.':contexto==='motoboy'?'Motoboy: entre com o e-mail cadastrado e sua senha.':contexto==='adm'?'Administração: entre com seu e-mail de acesso.':'Estabelecimento: entre pelo link da sua loja com seu CPF/CNPJ.'}</p>
      <Field label={forgot||contexto==='adm'?"E-mail":contexto==='motoboy'?"E-mail":"CPF ou CNPJ"} required><input type={forgot||contexto==='adm'||contexto==='motoboy'?"email":"text"} value={identifier} autoComplete="username" required onChange={e=>setIdentifier(e.target.value)} placeholder={forgot||contexto==='adm'||contexto==='motoboy'?"voce@empresa.com":"000.000.000-00"} autoCapitalize="none" spellCheck={false}/></Field>
      {!forgot&&<Field label="Senha" required><input type="password" value={password} required autoComplete="current-password" onChange={e=>setPassword(e.target.value)}/></Field>}
      <Notice message={action.message}/><Button disabled={action.busy}>{action.busy?'Aguarde…':forgot?'Enviar instruções':'Entrar'}</Button>
      {contexto!=='estabelecimento'&&<button type="button" className="text-btn" onClick={()=>{setForgot(v=>!v);setIdentifier('');setPassword('');action.setMessage(null)}}>{forgot?'Voltar ao login':'Esqueci minha senha'}</button>}
      <small>Primeiro acesso? Solicite seu cadastro e sua senha à administração.</small>
    </form></section></main>
}
