import React,{useState,useId,useRef} from 'react';
import {Link,useNavigate,useParams} from 'react-router-dom';
import {call,brl,useAction,useDoc,useRecords} from '../services';
import {Page,Field,Button,Notice,State,Search,Empty,More} from '../components/UI';
import {FenceEditor,AddressInput} from '../components/Maps';
import {documentDigits,maskDocument} from '../credentials';
const docName=t=>t==='estabelecimento'?'estabelecimentos':'motoboys';
const base=t=>'/admin/'+docName(t);
const normalDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?v:/^\d{2}\/\d{2}\/\d{4}$/.test(v||'')?v.split('/').reverse().join('-'):'';
const attachmentFields=[['fotoPerfil','Foto de perfil','image/jpeg,image/png,image/webp','JPG, PNG ou WebP · até 2 MB'],['habilitacao','CNH / habilitação','application/pdf,image/jpeg,image/png','PDF, JPG ou PNG · até 8 MB'],['comprovanteEndereco','Comprovante de endereço','application/pdf,image/jpeg,image/png','PDF, JPG ou PNG · até 8 MB'],['documentoVeiculo','Documento da moto ou carro','application/pdf,image/jpeg,image/png','PDF, JPG ou PNG · até 8 MB']];
async function readAttachment(file,type){
  const rule=attachmentFields.find(x=>x[0]===type);if(!file||!rule)return null;
  const max=type==='fotoPerfil'?2*1024*1024:8*1024*1024;if(file.size>max)throw Error(`${rule[1]} excede o limite de tamanho.`);
  if(!rule[2].split(',').includes(file.type))throw Error(`Formato não permitido para ${rule[1].toLowerCase()}.`);
  const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return {base64:btoa(binary),mime:file.type};
}
function PasswordControl({value,onChange,required=false,readOnly=false}){
  const [visible,setVisible]=useState(false),[copied,setCopied]=useState(false),inputId=useId();
  const generate=()=>{const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';const random=crypto.getRandomValues(new Uint8Array(18));onChange(Array.from(random,n=>alphabet[n%64]).join(''));setVisible(true);setCopied(false)};
  return <div className="credential-field">
    <label htmlFor={inputId}>{readOnly?'Nova senha definida':'Nova senha'}{required?' *':''}</label>
    <div className="credential-controls"><input id={inputId} type={visible?'text':'password'} autoComplete="new-password" spellCheck={false} autoCapitalize="none" value={value} required={required} minLength={10} maxLength={128} readOnly={readOnly} onChange={e=>{onChange(e.target.value);setCopied(false)}} placeholder="Mínimo de 10 caracteres"/>
    <Button type="button" secondary onClick={()=>setVisible(v=>!v)} aria-pressed={visible}>{visible?'Ocultar':'Mostrar'}</Button>{!readOnly&&<Button type="button" secondary onClick={generate}>Gerar</Button>}{readOnly&&<Button type="button" secondary onClick={async()=>{try{await navigator.clipboard.writeText(value);setCopied(true)}catch{setCopied(false);setVisible(true)}}}>{copied?'Copiada':'Copiar'}</Button>}</div>
    <small>{readOnly?'Disponível apenas nesta tela. Entregue ao titular por um canal seguro.':'Escolha uma senha exclusiva ou gere uma senha aleatória. A senha anterior não pode ser consultada.'}</small>
  </div>;
}
function Invite({link,onClose}){
  return link?<section className="notice success"><strong>Convite individual criado</strong><p>Compartilhe este link apenas com o titular por um canal seguro. Ele permite definir a própria senha.</p><input readOnly aria-label="Link de convite" value={link} onFocus={e=>e.target.select()}/><div className="toolbar"><Button type="button" onClick={()=>navigator.clipboard?.writeText(link)}>Copiar link</Button><Button secondary type="button" onClick={onClose}>Fechar</Button></div></section>:null;
}
export function Registry({type}){
  const [size,setSize]=useState(100),[search,setSearch]=useState(''),[invite,setInvite]=useState(''),[credit,setCredit]=useState(null),[passwordTarget,setPasswordTarget]=useState(null),[password,setPassword]=useState(''),[passwordDone,setPasswordDone]=useState(false);
  const state=useRecords(docName(type),'','','',size),action=useAction();
  const rows=state.items.filter(r=>[r.nome,r.cpf,r.documento,r.documentoNorm,r.email,r.celular,r.placa].some(x=>String(x||'').toLowerCase().includes(search.toLowerCase()))||(documentDigits(search).length>0&&documentDigits(r.documentoNorm||r.documento||r.cpf).includes(documentDigits(search))));
  const loja=type==='estabelecimento';
  const closePassword=()=>{setPasswordTarget(null);setPassword('');setPasswordDone(false)};
  const openPassword=r=>{setCredit(null);setInvite('');setPassword('');setPasswordDone(false);setPasswordTarget(r)};
  return <Page title={loja?'Estabelecimentos':'Motoboys'} subtitle="Gerencie cadastros, acessos e situação operacional." action={<Link className="btn" to={base(type)+'/novo'}>+ Novo {loja?'estabelecimento':'motoboy'}</Link>}>
    <Notice message={action.message}/><Invite link={invite} onClose={()=>setInvite('')}/>
    {passwordTarget&&<form className="panel form" onSubmit={async e=>{e.preventDefault();if(passwordDone)return;if(passwordTarget.authUid&&!window.confirm('Definir nova senha e encerrar as sessões anteriores?'))return;const r=await action.run(()=>call('definirSenha',{tipo:type,id:passwordTarget.id,senha:password}));if(r?.ok)setPasswordDone(true)}}>
      <h2>{passwordDone?'Acesso configurado':passwordTarget.authUid?'Redefinir senha':'Criar acesso'} · {passwordTarget.nome}</h2>
      <p>Login: <strong>{loja?maskDocument(passwordTarget.documentoNorm||passwordTarget.documento||passwordTarget.cpf):passwordTarget.email||'Informe o e-mail no cadastro'}</strong></p>
      {loja&&passwordTarget.authUid&&passwordTarget.acessoLogin!=='documento'&&!passwordDone&&<p>O acesso anterior por e-mail será substituído pelo CPF/CNPJ. O cadastro, o saldo e o histórico serão preservados.</p>}
      <PasswordControl key={passwordTarget.id+String(passwordDone)} required value={password} onChange={setPassword} readOnly={passwordDone}/>
      <div className="toolbar">{!passwordDone&&<Button disabled={action.busy}>Confirmar nova senha</Button>}<Button secondary type="button" disabled={action.busy} onClick={closePassword}>{passwordDone?'Fechar e ocultar senha':'Cancelar'}</Button></div>
    </form>}
    {credit&&<form className="panel" onSubmit={async e=>{e.preventDefault();const amount=Math.round(Number(credit.valor)*100);if(!window.confirm('Confirmar lançamento financeiro?'))return;const r=await action.run(()=>call(amount===0?'conciliarZero':'creditar',{id:credit.id,centavos:amount,motivo:credit.motivo,conciliar:credit.conciliar,requestId:credit.requestId}));if(r)setCredit(null)}}>
      <h2>{credit.conciliar?'Conciliar saldo legado':'Registrar crédito'} · {credit.nome}</h2><p>Registre apenas valores já conferidos. Nenhum pagamento é realizado por esta ação.</p>
      <div className="form-grid"><Field label="Valor (R$)" required><input type="number" min={credit.conciliar?0:.01} step=".01" required value={credit.valor} onChange={e=>setCredit({...credit,valor:e.target.value})}/></Field><Field label="Justificativa" required><input required minLength={5} value={credit.motivo} onChange={e=>setCredit({...credit,motivo:e.target.value})}/></Field></div>
      <div className="toolbar"><Button disabled={action.busy}>Confirmar</Button><Button secondary type="button" onClick={()=>setCredit(null)}>Cancelar</Button></div>
    </form>}
    <section className="panel"><div className="toolbar"><Search value={search} onChange={setSearch} placeholder={loja?'Buscar nome, CNPJ, CPF ou e-mail':'Buscar nome, CPF, placa ou e-mail'}/><span className="muted">{rows.length} / {state.items.length} registros carregados</span></div>
      <State state={state}>{rows.length===0?<Empty/>:<div className="table-wrap"><table><thead><tr><th>Nome</th><th>Documento</th><th>Contato</th><th>Situação</th>{loja&&<th>Produção</th>}<th>Acesso</th>{loja&&<th>Saldo</th>}<th>Ações</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}>
        <td><strong>{r.nome||'Sem nome'}</strong><small>{loja?r.cidade||r.endereco:r.placa||'—'}</small></td><td>{maskDocument(r.documentoNorm||r.cpf||r.documento)||'—'}</td><td>{r.email||'—'}<small>{r.celular}</small></td><td><span className={'status '+(r.ativo!==false?'green':'red')}>{r.ativo!==false?'Ativo':'Suspenso'}</span></td>{loja&&<td><span className={'status '+(r.producaoAtiva===true?'green':'amber')}>{r.producaoAtiva===true?'Ativa no ar':'Inativa'}</span></td>}<td><span className={'status '+(r.authUid?'green':'amber')}>{r.authUid?(loja?(r.acessoLogin==='documento'?'CPF/CNPJ':'E-mail legado'):'Vinculado'):'Pendente'}</span>{!loja&&r.testeSemAnexos===true&&<small>Conta de teste sem anexos</small>}</td>
        {loja&&<td>{r.financeiroRevisado===true?brl(r.saldoCentavos):<span className="status amber">Conciliar {brl(Math.round(Number(r.saldo||0)*100))}</span>}</td>}
        <td><div className="row-actions">{loja&&<><Link className="small-link" to={'/admin/estabelecimentos/'+r.id+'/tela'}>Ver tela da loja</Link>{r.slug&&<button type="button" className="small-link" onClick={()=>navigator.clipboard?.writeText(window.location.origin+'/entrar/'+r.slug)}>Copiar login da loja</button>}</>}<Link className="small-link" to={base(type)+'/'+r.id}>Editar</Link><Button secondary disabled={action.busy||r.ativo===false||!!passwordTarget} onClick={()=>openPassword(r)}>{r.authUid?(loja&&r.acessoLogin!=='documento'?'Migrar login':'Redefinir senha'):'Definir senha'}</Button>{!loja&&!r.authUid&&<Button secondary disabled={action.busy||r.ativo===false||!!passwordTarget} onClick={async()=>{const result=await action.run(()=>call('emitirConvite',{tipo:type,id:r.id}));if(result?.invite)setInvite(result.invite)}}>Convidar</Button>}<Button secondary disabled={action.busy} onClick={()=>{if(window.confirm(r.ativo!==false?'Suspender acesso?':'Reativar acesso?'))action.run(()=>call('alterarAtivo',{tipo:type,id:r.id,ativo:r.ativo===false}))}}>{r.ativo!==false?'Suspender':'Reativar'}</Button>{loja&&<Button secondary disabled={action.busy} onClick={()=>{const ativar=r.producaoAtiva!==true;if(window.confirm(ativar?'Ativar '+r.nome+' em produção? Ela aparece na vitrine e passa a aceitar pedidos.':'Inativar '+r.nome+'? Ela sai da vitrine e para de aceitar pedidos.'))action.run(()=>call('alterarProducaoLoja',{id:r.id,ativo:ativar}),ativar?r.nome+' ativa em produção: já aparece na vitrine e aceita pedidos.':r.nome+' inativa: fora da vitrine e sem pedidos.')}}>{r.producaoAtiva===true?'Inativar produção':'Ativar produção'}</Button>}{loja&&<Button secondary onClick={()=>{closePassword();setCredit({id:r.id,nome:r.nome,conciliar:r.financeiroRevisado!==true,valor:r.financeiroRevisado===true?'':String(Number(r.saldo||0)),motivo:'',requestId:crypto.randomUUID()})}}>{r.financeiroRevisado===true?'Crédito':'Conciliar'}</Button>}</div></td>
      </tr>)}</tbody></table></div>}</State><More count={state.items.length} size={size} setSize={setSize}/></section>
  </Page>;
}
export function RegistryForm({type,create=false}){
  const {id}=useParams(),state=useDoc(docName(type),create?null:id);
  return create?<Form type={type}/>:<State state={state}>{state.item?<Form key={state.item.id} initial={state.item} type={type}/>:<Empty>Cadastro inexistente.</Empty>}</State>
}
function Form({type,initial={}}){
  const loja=type==='estabelecimento',navigate=useNavigate(),action=useAction(),[data,setData]=useState({...initial,documento:maskDocument(initial.documento||initial.documentoNorm||initial.cpf),cpf:maskDocument(initial.cpf||initial.documentoNorm,11),cnhValidade:normalDate(initial.cnhValidade)}),[attachments,setAttachments]=useState({}),[password,setPassword]=useState(''),[passwordDone,setPasswordDone]=useState(false),[invite,setInvite]=useState(''),[lookup,setLookup]=useState(false),[savedId,setSavedId]=useState(initial.id||null);
  const cidadeManual=useRef(!!initial.cidade),cercaManual=useRef(!!initial.cerca);
  const field=(k,label,opts={})=><Field key={k} label={label} required={opts.required}><input {...opts} value={data[k]??''} onChange={e=>{if(k==='cidade')cidadeManual.current=true;setData(x=>({...x,[k]:['documento','cpf'].includes(k)?maskDocument(e.target.value,k==='cpf'?11:14):e.target.value}))}}/></Field>;
  const enderecoField=<Field label="Endereço completo de coleta" required><AddressInput required placeholder="Digite e escolha o endereço na lista" value={data.endereco||''} onChange={v=>setData(x=>({...x,endereco:v}))} onSelect={sel=>setData(x=>({...x,endereco:sel.endereco,...(!cidadeManual.current&&sel.cidadeUf?{cidade:sel.cidadeUf}:{}),...(!cercaManual.current?{cerca:{tipo:'circulo',lat:sel.lat,lng:sel.lng,raio:Number(x.cerca?.raio)||300}}:{})} ))}/><small>Escolha na lista para preencher cidade/UF e centrar a cerca. Ajuste manual de cidade/cerca não é sobrescrito.</small></Field>;
  const consult=async()=>{
    const n=String(data.documento||'').replace(/\D/g,'');if(n.length!==14){action.setMessage({error:true,text:'Informe um CNPJ com 14 dígitos.'});return}
    setLookup(true);try{const r=await fetch('https://brasilapi.com.br/api/cnpj/v1/'+n);if(!r.ok)throw Error('CNPJ não encontrado.');const j=await r.json();setData(x=>({...x,nome:j.nome_fantasia||j.razao_social,endereco:[j.logradouro,j.numero,j.bairro,j.municipio,j.uf].filter(Boolean).join(', '),cidade:[j.municipio,j.uf].filter(Boolean).join('/'),celular:x.celular||j.ddd_telefone_1,email:x.email||j.email||''}));action.setMessage({text:'Dados encontrados. Confira antes de salvar.'})}catch(e){action.setMessage({error:true,text:e.message+' Preencha manualmente.'})}finally{setLookup(false)}
  };
  const submit=async e=>{
    e.preventDefault();if(initial.authUid&&password&&!window.confirm('Definir nova senha e encerrar as sessões anteriores?'))return;
    const keys=loja?['nome','documento','email','celular','endereco','responsavel','cidade','slug','cerca','producaoAtiva']:['nome','cpf','email','celular','cnh','cnhCategoria','cnhValidade','placa','modelo','pix','elegibilidadeVerificada','testeSemAnexos'];
    const dados=Object.fromEntries(keys.filter(k=>data[k]!==undefined).map(k=>[k,data[k]]));
    // Motoboy: salva sem senha, envia anexos e só então define a senha (o servidor
    // exige os 4 anexos recebidos); definir antes deixava o acesso pendente.
    const senhaDepois=!loja&&!!password;
    const r=await action.run(()=>call('salvarCadastro',{tipo:type,id:savedId,dados,...(password&&!senhaDepois?{senha:password}:{}),convidar:!loja&&!initial.authUid&&!password&&e.nativeEvent.submitter?.value==='invite'}),'Cadastro salvo.');
    if(r?.id)setSavedId(r.id);if(r?.invite)setInvite(r.invite);
    let uploadsOk=true;if(r?.id&&!loja){for(const [tipo,file] of Object.entries(attachments)){if(!file)continue;try{const payload=await readAttachment(file,tipo);const uploaded=await action.run(()=>call('enviarAnexoMotoboy',{id:r.id,tipo,...payload}),'Anexo enviado.');if(!uploaded?.ok)uploadsOk=false}catch(error){uploadsOk=false;action.setMessage({error:true,text:error.message||'Não foi possível preparar o anexo.'})}}}
    if(!uploadsOk)return;
    if(senhaDepois&&r?.id){const acesso=await action.run(()=>call('definirSenha',{tipo:type,id:r.id,senha:password}));if(acesso?.ok){setPasswordDone(true);return}action.setMessage({error:true,text:'Cadastro salvo, mas o acesso não foi concluído. Confira os 4 anexos (ou marque conta de teste) e clique em salvar novamente.'});return}
    if(r?.pendente){action.setMessage({error:true,text:'Cadastro salvo e documentos enviados. Confira os anexos e repita a ação de acesso para concluir.'});return}if(r?.ok&&password){setPasswordDone(true);return}if(r?.id&&!r.invite&&!r.pendente)navigate(base(type));
  };
  return <Page title={initial.id?'Editar cadastro':loja?'Novo estabelecimento':'Novo motoboy'} subtitle="Dados cadastrais e acesso individual." action={<Link className="btn secondary" to={base(type)}>Voltar</Link>}>
    <Notice message={action.message}/><Invite link={invite} onClose={()=>navigate(base(type))}/>
    {passwordDone?<section className="panel form"><h2>Cadastro e acesso configurados</h2><p>Login: <strong>{loja?maskDocument(data.documento):data.email}</strong></p><PasswordControl readOnly value={password} onChange={setPassword}/><div className="toolbar"><Button type="button" onClick={()=>{setPassword('');navigate(base(type))}}>Fechar e ir para cadastros</Button></div></section>:<>
    <form className="panel form" onSubmit={submit}>
      <h2>Identificação</h2><div className="form-grid">{field(loja?'documento':'cpf',loja?'CPF / CNPJ':'CPF',{required:true,disabled:!!initial.authUid,inputMode:'numeric'})}{loja&&<div className="align-end"><Button secondary type="button" disabled={lookup} onClick={consult}>{lookup?'Consultando…':'Consultar CNPJ'}</Button></div>}{field('nome',loja?'Nome fantasia':'Nome completo',{required:true})}{field('email',loja?'E-mail de contato (opcional)':'E-mail para acesso',{type:'email',required:!loja,disabled:!loja&&!!initial.authUid})}{field('celular','Telefone / WhatsApp',{required:true,inputMode:'tel'})}
      {loja?<>{field('responsavel','Responsável',{required:true})}{field('cidade','Cidade / UF',{required:true})}{enderecoField}{field('slug','Identificador (opcional)')}</>:<>{field('cnh','Número CNH',{required:true})}{field('cnhCategoria','Categoria CNH',{required:true})}{field('cnhValidade','Validade CNH',{required:true,type:'date'})}{field('placa','Placa',{required:true})}{field('modelo','Modelo / ano')}{field('pix','Chave Pix para repasse',{required:true})}</>}
      </div>
      {!loja&&initial.id&&!initial.authUid&&data.testeSemAnexos!==true&&attachmentFields.some(([k])=>initial.anexos?.[k]?.estado!=='recebido')&&<section className="notice error"><strong>Acesso pendente:</strong> falta enviar {attachmentFields.filter(([k])=>initial.anexos?.[k]?.estado!=='recebido').map(([,l])=>l).join(', ')}. Envie abaixo, defina a senha e salve — o login só é criado com os 4 anexos recebidos.</section>}
      {!loja&&<><h2>Documentos e foto</h2><p className="muted">Anexos visíveis somente para a administração. Não envie documentos de outra pessoa. Ao abrir um anexo existente, o acesso expira em poucos minutos.</p><div className="form-grid">{attachmentFields.map(([key,label,accept,help])=><Field key={key} label={label}><input type="file" accept={accept} onChange={e=>setAttachments(x=>({...x,[key]:e.target.files?.[0]||null}))}/><small>{attachments[key]?.name|| (initial.anexos?.[key]?.estado==='recebido'?'Documento já recebido':'Nenhum arquivo selecionado')} · {help}</small>{initial.anexos?.[key]?.estado==='recebido'&&<Button type="button" secondary disabled={action.busy} onClick={async()=>{const r=await action.run(()=>call('abrirAnexoMotoboy',{id:initial.id,tipo:key}));if(r?.url)window.open(r.url,'_blank','noopener,noreferrer')}}>Abrir anexo</Button>}</Field>)}</div></>}
      {loja&&<><h2>Produção</h2><label className="check"><input type="checkbox" checked={data.producaoAtiva===true} onChange={e=>setData(x=>({...x,producaoAtiva:e.target.checked}))}/> <strong>Loja ativa em produção</strong> — aparece na vitrine pública e aceita pedidos. Desmarcado (padrão), a loja fica inativa: fora da vitrine e sem concluir compra.</label></>}
      {loja?<><h2>Área de atendimento</h2><FenceEditor key={data.cerca?.lat!=null?data.cerca.lat+','+data.cerca.lng:'sem-centro'} value={data.cerca||null} onChange={v=>{cercaManual.current=true;setData(x=>({...x,cerca:v}))}}/></>:<><label className="check"><input type="checkbox" required checked={data.elegibilidadeVerificada===true} onChange={e=>setData(x=>({...x,elegibilidadeVerificada:e.target.checked}))}/> Confirmei a elegibilidade legal do entregador adulto e conferi sua habilitação e documentação.</label><label className="check"><input type="checkbox" checked={data.testeSemAnexos===true} onChange={e=>setData(x=>({...x,testeSemAnexos:e.target.checked}))}/> Conta de teste — liberar acesso sem anexos (exceção só do ADM; motoboy real continua exigindo os 4 anexos).</label></>}
      <h2>Acesso ao sistema</h2>
      {loja&&<p className="muted">Login: <strong>{data.documento||'CPF/CNPJ informado acima'}</strong>{initial.authUid&&initial.acessoLogin!=='documento'?' · Defina uma senha para migrar o acesso anterior por e-mail.':''}</p>}
      <PasswordControl value={password} onChange={setPassword} required={loja&&!initial.id}/>
      {initial.id&&<small>Para manter a senha atual, deixe o campo em branco. O e-mail de contato da loja não é a credencial de login após a migração.</small>}
      <div className="toolbar"><Button disabled={action.busy} value="save">{password?'Salvar e definir senha':'Salvar cadastro'}</Button>{!loja&&!initial.authUid&&!password&&<Button disabled={action.busy} value="invite" secondary>Salvar e criar convite</Button>}</div>
      <small>A senha é protegida pelo Firebase Authentication; apenas a nova credencial pode ser vista antes de fechar esta tela.</small>
    </form></>}
  </Page>;
}
