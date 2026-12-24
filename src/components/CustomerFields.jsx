import React from 'react';
import {Button,Field} from './UI';
import {emptyAddress,paymentLabels} from '../menuUtils';
const ufs='AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
export function AddressFields({addresses,onChange,max=5}){
  const update=(i,k,v)=>onChange(addresses.map((a,j)=>i===j?{...a,[k]:v}:a));
  return <div className="address-fields">{addresses.map((a,i)=><fieldset key={i} className="address-card"><legend>Endereço {i+1}</legend><div className="form-grid">
    { [['rotulo','Identificação (ex.: casa)',35,false],['logradouro','Rua / avenida',120,true],['numero','Número',15,true],['bairro','Bairro',80,true],['cidade','Cidade',80,true],['cep','CEP (opcional)',9,false],['complemento','Complemento (opcional)',80,false]].map(([k,l,maxLength,required])=><Field key={k} label={l} required={required}><input required={required} value={a[k]||''} maxLength={maxLength} onChange={e=>update(i,k,e.target.value)}/></Field>)}
    <Field label="UF" required><select value={a.uf||'SP'} onChange={e=>update(i,'uf',e.target.value)}>{ufs.map(uf=><option key={uf}>{uf}</option>)}</select></Field></div><Button type="button" secondary onClick={()=>onChange(addresses.filter((_,j)=>i!==j))}>Remover endereço</Button></fieldset>)}
    {addresses.length<max&&<Button type="button" secondary onClick={()=>onChange([...addresses,emptyAddress()])}>+ Adicionar endereço</Button>}
  </div>;
}
export function ContactFields({data,setData,locked=false,methods=Object.keys(paymentLabels)}){
  const field=(k,v)=>setData(x=>({...x,[k]:v}));
  return <div className="form-grid"><Field label="Nome" required><input required maxLength={100} value={data.nome||''} onChange={e=>field('nome',e.target.value)} autoComplete="name"/></Field><Field label="Tipo de contato" required><select disabled={locked} value={data.tipoContato} onChange={e=>setData(x=>({...x,tipoContato:e.target.value,contato:''}))}><option value="telefone">Telefone / WhatsApp</option><option value="email">E-mail</option></select></Field><Field label={data.tipoContato==='email'?'E-mail':'Telefone com DDD'} required><input required disabled={locked} type={data.tipoContato==='email'?'email':'tel'} maxLength={data.tipoContato==='email'?254:20} autoComplete={data.tipoContato==='email'?'email':'tel'} value={data.contato||''} onChange={e=>field('contato',e.target.value)}/></Field><Field label="Forma de pagamento preferida (opcional)"><select value={data.formaPagamento||''} onChange={e=>field('formaPagamento',e.target.value)}><option value="">Sem preferência</option>{[...new Set([...methods,...(data.formaPagamento?[data.formaPagamento]:[])])].map(p=><option key={p} value={p}>{paymentLabels[p]}</option>)}</select></Field></div>;
}
