import React,{useState} from 'react';
import {login,reset,useAction} from '../services';
import {Notice,Field,Button} from '../components/UI';
export function Login(){
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[forgot,setForgot]=useState(false);
  const action=useAction();
  return <main className="login-screen"><section className="login-hero"><div className="brand"><span className="brandmark">TC</span> Tocou, Chegou</div><div><span className="eyebrow">LOGÍSTICA URBANA</span><h1>Entregas organizadas.<br/>Operação conectada.</h1><p>Gerencie solicitações e acompanhe sua operação em um único lugar.</p></div><span className="hero-footer">Portal de gestão • São Carlos, SP</span></section>
    <section className="login-pane"><form className="login-form" onSubmit={e=>{e.preventDefault();action.run(()=>forgot?reset(email):login(email,password),forgot?'Se a conta existir, enviaremos as instruções de recuperação.':'Sessão iniciada.')}}>
      <span className="eyebrow dark">ACESSO SEGURO</span><h2>{forgot?'Recuperar acesso':'Bem-vindo'}</h2><p>{forgot?'Informe o e-mail vinculado à sua conta.':'Entre com o e-mail cadastrado.'}</p>
      <Field label="E-mail" required><input type="email" value={email} autoComplete="username" required onChange={e=>setEmail(e.target.value)} placeholder="voce@empresa.com"/></Field>
      {!forgot&&<Field label="Senha" required><input type="password" value={password} required autoComplete="current-password" onChange={e=>setPassword(e.target.value)}/></Field>}
      <Notice message={action.message}/><Button disabled={action.busy}>{action.busy?'Aguarde…':forgot?'Enviar instruções':'Entrar'}</Button>
      <button type="button" className="text-btn" onClick={()=>{setForgot(v=>!v);action.setMessage(null)}}>{forgot?'Voltar ao login':'Esqueci minha senha'}</button>
      <small>Primeiro acesso? Solicite seu convite individual à administração.</small>
    </form></section></main>
}
