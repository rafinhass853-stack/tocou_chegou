import React from 'react';
export function Notice({message}){return message?<div role={message.error?'alert':'status'} className={'notice '+(message.error?'error':'success')}>{message.text}</div>:null}
export function State({state,children}){if(state.loading)return <div className="empty" role="status">Carregando…</div>;if(state.error)return <div className="notice error" role="alert">Não foi possível carregar os dados. {state.error}</div>;return children}
export function Page({title,subtitle,action,children}){return <><header className="page-header"><div><h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}</div>{action}</header>{children}</>}
export function Metric({label,value,detail}){return <article className="metric" aria-label={`${label}: ${value}`}><span>{label}</span><strong>{value}</strong>{detail&&<small>{detail}</small>}</article>}
export function Field({label,children,required}){return <label className="field"><span>{label}{required?' *':''}</span>{children}</label>}
export function Button({children,secondary=false,danger=false,...props}){return <button className={danger?'btn danger':secondary?'btn secondary':'btn'} {...props}>{children}</button>}
export function Empty({children='Nenhum registro encontrado.'}){return <div className="empty" role="status">{children}</div>}
export function More({count,size,setSize}){return count>=size?<div className="table-footer"><Button secondary onClick={()=>setSize(s=>s+100)}>Carregar mais registros</Button></div>:null}
export function Search({value,onChange,placeholder='Buscar…'}){return <input type="search" className="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={e=>onChange(e.target.value)}/>}
