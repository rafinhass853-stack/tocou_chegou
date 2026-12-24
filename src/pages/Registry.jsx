import React,{useState} from 'react';
import {Link,useNavigate,useParams} from 'react-router-dom';
import {call,brl,useAction,useDoc,useRecords} from '../services';
import {Page,Field,Button,Notice,State,Search,Empty,More} from '../components/UI';
import {FenceEditor} from '../components/Maps';
const docName=t=>t==='estabelecimento'?'estabelecimentos':'motoboys';
const base=t=>'/admin/'+docName(t);
const normalDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?v:/^\d{2}\/\d{2}\/\d{4}$/.test(v||'')?v.split('/').reverse().join('-'):'';
function Invite({link,onClose}){
  return link?<section className="notice success"><strong>Convite individual criado</strong><p>Compartilhe este link apenas com o titular por um canal seguro. Ele permite definir a própria senha.</p><input readOnly aria-label="Link de convite" value={link} onFocus={e=>e.target.select()}/><div className="toolbar"><Button type="button" onClick={()=>navigator.clipboard?.writeText(link)}>Copiar link</Button><Button secondary type="button" onClick={onClose}>Fechar</Button></div></section>:null;
}
export function Registry({type}){
  const [size,setSize]=useState(100),[search,setSearch]=useState(''),[invite,setInvite]=useState(''),[credit,setCredit]=useState(null);
  const state=useRecords(docName(type),'','','',size),action=useAction();
  const rows=state.items.filter(r=>[r.nome,r.cpf,r.documento,r.email,r.celular,r.placa].some(x=>String(x||'').toLowerCase().includes(search.toLowerCase())));
  const loja=type==='estabelecimento';
  return <Page title={loja?'Estabelecimentos':'Motoboys'} subtitle="Gerencie cadastros, acessos e situação operacional." action={<Link className="btn" to={base(type)+'/novo'}>+ Novo {loja?'estabelecimento':'motoboy'}</Link>}>
    <Notice message={action.message}/><Invite link={invite} onClose={()=>setInvite('')}/>
    {credit&&<form className="panel" onSubmit={async e=>{e.preventDefault();const amount=Math.round(Number(credit.valor)*100);if(!window.confirm('Confirmar lançamento financeiro?'))return;const r=await action.run(()=>call(amount===0?'conciliarZero':'creditar',{id:credit.id,centavos:amount,motivo:credit.motivo,conciliar:credit.conciliar,requestId:credit.requestId}));if(r)setCredit(null)}}>
      <h2>{credit.conciliar?'Conciliar saldo legado':'Registrar crédito'} · {credit.nome}</h2><p>Registre apenas valores já conferidos. Nenhum pagamento é realizado por esta ação.</p>
      <div className="form-grid"><Field label="Valor (R$)" required><input type="number" min={credit.conciliar?0:.01} step=".01" required value={credit.valor} onChange={e=>setCredit({...credit,valor:e.target.value})}/></Field><Field label="Justificativa" required><input required minLength={5} value={credit.motivo} onChange={e=>setCredit({...credit,motivo:e.target.value})}/></Field></div>
      <div className="toolbar"><Button disabled={action.busy}>Confirmar</Button><Button secondary type="button" onClick={()=>setCredit(null)}>Cancelar</Button></div>
    </form>}
    <section className="panel"><div className="toolbar"><Search value={search} onChange={setSearch} placeholder={loja?'Buscar nome, CNPJ, CPF ou e-mail':'Buscar nome, CPF, placa ou e-mail'}/><span className="muted">{rows.length} / {state.items.length} registros carregados</span></div>
      <State state={state}>{rows.length===0?<Empty/>:<div className="table-wrap"><table><thead><tr><th>Nome</th><th>Documento</th><th>Contato</th><th>Situação</th><th>Acesso</th>{loja&&<th>Saldo</th>}<th>Ações</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}>
        <td><strong>{r.nome||'Sem nome'}</strong><small>{loja?r.cidade||r.endereco:r.placa||'—'}</small></td><td>{r.documentoNorm||r.cpf||r.documento||'—'}</td><td>{r.email||'—'}<small>{r.celular}</small></td><td><span className={'status '+(r.ativo!==false?'green':'red')}>{r.ativo!==false?'Ativo':'Suspenso'}</span></td><td><span className={'status '+(r.authUid?'green':'amber')}>{r.authUid?'Vinculado':'Pendente'}</span></td>
        {loja&&<td>{r.financeiroRevisado===true?brl(r.saldoCentavos):<span className="status amber">Conciliar {brl(Math.round(Number(r.saldo||0)*100))}</span>}</td>}
        <td><div className="row-actions"><Link className="small-link" to={base(type)+'/'+r.id}>Editar</Link><Button secondary disabled={action.busy||r.ativo===false} onClick={async()=>{if(r.authUid&&!window.confirm('Emitir novo link de redefinição?'))return;const result=await action.run(()=>call('emitirConvite',{tipo:type,id:r.id}));if(result?.invite)setInvite(result.invite)}}>{r.authUid?'Redefinir':'Convidar'}</Button><Button secondary disabled={action.busy} onClick={()=>{if(window.confirm(r.ativo!==false?'Suspender acesso?':'Reativar acesso?'))action.run(()=>call('alterarAtivo',{tipo:type,id:r.id,ativo:r.ativo===false}))}}>{r.ativo!==false?'Suspender':'Reativar'}</Button>{loja&&<Button secondary onClick={()=>setCredit({id:r.id,nome:r.nome,conciliar:r.financeiroRevisado!==true,valor:r.financeiroRevisado===true?'':String(Number(r.saldo||0)),motivo:'',requestId:crypto.randomUUID()})}>{r.financeiroRevisado===true?'Crédito':'Conciliar'}</Button>}</div></td>
      </tr>)}</tbody></table></div>}</State><More count={state.items.length} size={size} setSize={setSize}/></section>
  </Page>;
}
export function RegistryForm({type,create=false}){
  const {id}=useParams(),state=useDoc(docName(type),create?null:id);
  return create?<Form type={type}/>:<State state={state}>{state.item?<Form key={state.item.id} initial={state.item} type={type}/>:<Empty>Cadastro inexistente.</Empty>}</State>
}
function Form({type,initial={}}){
  const loja=type==='estabelecimento',navigate=useNavigate(),action=useAction(),[data,setData]=useState({...initial,cnhValidade:normalDate(initial.cnhValidade)}),[invite,setInvite]=useState(''),[lookup,setLookup]=useState(false),[savedId,setSavedId]=useState(initial.id||null);
  const field=(k,label,opts={})=><Field key={k} label={label} required={opts.required}><input {...opts} value={data[k]??''} onChange={e=>setData(x=>({...x,[k]:e.target.value}))}/></Field>;
  const consult=async()=>{
    const n=String(data.documento||'').replace(/\D/g,'');if(n.length!==14){action.setMessage({error:true,text:'Informe um CNPJ com 14 dígitos.'});return}
    setLookup(true);try{const r=await fetch('https://brasilapi.com.br/api/cnpj/v1/'+n);if(!r.ok)throw Error('CNPJ não encontrado.');const j=await r.json();setData(x=>({...x,nome:j.nome_fantasia||j.razao_social,endereco:[j.logradouro,j.numero,j.bairro,j.municipio,j.uf].filter(Boolean).join(', '),cidade:[j.municipio,j.uf].filter(Boolean).join('/'),celular:j.ddd_telefone_1||x.celular}));action.setMessage({text:'Dados encontrados. Confira antes de salvar.'})}catch(e){action.setMessage({error:true,text:e.message+' Preencha manualmente.'})}finally{setLookup(false)}
  };
  const submit=async e=>{e.preventDefault();const r=await action.run(()=>call('salvarCadastro',{tipo:type,id:savedId,dados:data,convidar:!initial.authUid&&e.nativeEvent.submitter?.value==='invite'}),'Cadastro salvo.');if(r?.id)setSavedId(r.id);if(r?.invite)setInvite(r.invite);if(r?.id&&!r.invite&&!r.pendente)navigate(base(type))};
  return <Page title={initial.id?'Editar cadastro':loja?'Novo estabelecimento':'Novo motoboy'} subtitle="Dados cadastrais e acesso individual." action={<Link className="btn secondary" to={base(type)}>Voltar</Link>}>
    <Notice message={action.message}/><Invite link={invite} onClose={()=>navigate(base(type))}/>
    <form className="panel form" onSubmit={submit}>
      <h2>Identificação</h2><div className="form-grid">{field(loja?'documento':'cpf',loja?'CPF / CNPJ':'CPF',{required:true,disabled:!!initial.authUid,inputMode:'numeric'})}{loja&&<div className="align-end"><Button secondary type="button" disabled={lookup} onClick={consult}>{lookup?'Consultando…':'Consultar CNPJ'}</Button></div>}{field('nome',loja?'Nome fantasia':'Nome completo',{required:true})}{field('email','E-mail real para acesso',{type:'email',required:true,disabled:!!initial.authUid})}{field('celular','Telefone / WhatsApp',{required:true,inputMode:'tel'})}
      {loja?<>{field('responsavel','Responsável',{required:true})}{field('cidade','Cidade / UF',{required:true})}{field('endereco','Endereço completo de coleta',{required:true})}{field('slug','Identificador (opcional)')}</>:<>{field('cnh','Número CNH',{required:true})}{field('cnhCategoria','Categoria CNH',{required:true})}{field('cnhValidade','Validade CNH',{required:true,type:'date'})}{field('placa','Placa',{required:true})}{field('modelo','Modelo / ano')}{field('pix','Chave Pix (restrita à administração)')}</>}
      </div>
      {loja?<><h2>Área de atendimento</h2><FenceEditor value={data.cerca||null} onChange={v=>setData(x=>({...x,cerca:v}))}/></>:<label className="check"><input type="checkbox" required checked={data.elegibilidadeVerificada===true} onChange={e=>setData(x=>({...x,elegibilidadeVerificada:e.target.checked}))}/> Confirmei a elegibilidade legal do entregador adulto e conferi sua habilitação e documentação.</label>}
      <div className="toolbar"><Button disabled={action.busy} value="save">Salvar cadastro</Button>{!initial.authUid&&<Button disabled={action.busy} value="invite" secondary>Salvar e criar convite</Button>}</div>
      <small>Nenhuma senha é armazenada no cadastro. Convites são individuais e exigem definição da senha pelo titular.</small>
    </form>
  </Page>;
}
