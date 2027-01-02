import React,{useEffect,useRef,useState} from 'react';
import {useParams} from 'react-router-dom';
import {call,brl,useAction,useDoc,useSession} from '../services';
import {Button,Notice} from '../components/UI';
import {AddressFields,ContactFields} from '../components/CustomerFields';
import {AddressInput,MapPanel} from '../components/Maps';
import {paymentLabels,promotionActive,promotionFor,promotionTerms} from '../menuUtils';
import {emptyAddress,normalizeAddress,mergeSavedAddress,addressFromPlace,hasCoords} from '../customerAddress';

export function useMenuClock(){
  const [ms,set]=useState(Date.now());useEffect(()=>{const i=setInterval(()=>set(Date.now()),15000);return()=>clearInterval(i)},[]);return ms;
}
function accentText(hex){
  const c=hex.slice(1).match(/.{2}/g)?.map(x=>parseInt(x,16)/255)||[0,0,0];
  const luminance=c.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
  return luminance>.179?'#121827':'#ffffff';
}
function Initial({name}){return <span aria-hidden="true">{(name||'R').trim().slice(0,2).toUpperCase()}</span>}
function FoodCard({item,type,promos,ms,qty=0,onQty}){
  const deal=promotionFor(promos,type,item.id,ms);
  return <article className="food-card">
    {item.imagemUrl?<img className="food-photo" loading="lazy" decoding="async" alt={item.nome} src={item.imagemUrl}/>:<div className="food-photo food-placeholder"><Initial name={item.nome}/></div>}
    <div className="food-body"><div className="food-tags">{deal?<span className="food-badge">{deal.nome}</span>:item.destaque?<span className="food-badge subtle">Destaque</span>:type==='combo'?<span className="food-badge subtle">Combo</span>:null}</div><h3>{item.nome}</h3>{item.descricao&&<p>{item.descricao}</p>}{item.componentes?.length>0&&<ul className="combo-components">{item.componentes.map((x,i)=><li key={i}>{x.quantidade}× {x.nome}</li>)}</ul>}
      <div className="food-prices">{deal&&<del>{brl(item.precoCentavos)}</del>}<strong>{brl(deal?.precoCentavos||item.precoCentavos)}</strong></div>{deal&&promotionTerms(deal)&&<small className="food-terms">{promotionTerms(deal)}</small>}
      {item.esgotado?<span className="status red">Esgotado</span>:onQty&&<div className="qty-controls">{qty>0?<><button type="button" aria-label={'Diminuir '+item.nome} onClick={()=>onQty(qty-1)}>−</button><strong>{qty}</strong><button type="button" aria-label={'Aumentar '+item.nome} onClick={()=>onQty(qty+1)}>+</button></>:<button type="button" className="catalog-button compact" onClick={()=>onQty(1)}>Adicionar</button>}</div>}
    </div>
  </article>
}
function PublicCustomerForm({menu}){
  const [data,setData]=useState({nome:'',tipoContato:'telefone',contato:'',enderecos:[],formaPagamento:''}),[aceite,setAceite]=useState(false),[marketing,setMarketing]=useState(false),[website,setWebsite]=useState(''),[done,setDone]=useState(false),action=useAction();
  if(done){const onlineSel=['pix_online','debito_online','cartao_online'].includes(formaPagamento),pay=done.pagamento,expirado=pay?.expiraEm&&pay.expiraEm<=Date.now()&&payStatus!=='pago';
    return <section className="catalog-registration" id="pedido"><h2>{payStatus==='pago'?'Pagamento confirmado!':'Pedido enviado!'}</h2><p>Pedido <strong>#{done.id.slice(-8)}</strong> · Total {brl(pay?.totalCentavos||done.totalCentavos)}.</p>
    {done.codigoEntrega&&<p><strong>PIN de entrega: {done.codigoEntrega}</strong> — informe só ao receber. Preparo estimado: {done.tempoPreparoMinutos||30} min.</p>}
    <Notice message={action.message}/>
    {payStatus==='pago'?<p className="status green">✓ Pagamento online confirmado pelo Mercado Pago. A loja já pode aceitar seu pedido.</p>
    :onlineSel?(pay?.pixCopiaCola||pay?.invoiceUrl?<>
      {formaPagamento==='pix_online'?<><h3>Pague com Pix Mercado Pago</h3>
        {pay.pixQrBase64?<img alt="QR Code Pix Mercado Pago" style={{width:240,height:240,maxWidth:'100%'}} src={'data:image/png;base64,'+pay.pixQrBase64}/>:pay.invoiceUrl&&<p><a className="catalog-button" href={pay.invoiceUrl} target="_blank" rel="noreferrer">Abrir QR Code no Mercado Pago</a></p>}
        {pay.pixCopiaCola&&<><p><small>Pix copia e cola:</small><br/><code style={{wordBreak:'break-all'}}>{pay.pixCopiaCola}</code></p><button type="button" className="catalog-button compact" onClick={async()=>{try{await navigator.clipboard.writeText(pay.pixCopiaCola);action.setMessage({text:'Código Pix copiado.'})}catch{action.setMessage({text:'Copie o código Pix acima manualmente.',error:true})}}}>Copiar código Pix</button></>}
      </>:<><p>Pague no checkout oficial do Mercado Pago{pay.taxaGatewayCentavos?' (inclui taxa do gateway de '+brl(pay.taxaGatewayCentavos)+')':''}:</p><a className="catalog-button" href={pay.invoiceUrl} target="_blank" rel="noreferrer">Pagar agora no Mercado Pago</a></>}
      <p className="status amber">{expirado?'Este Pix expirou. Gere um novo abaixo.':'⏳ Aguardando pagamento — confirmação automática assim que o Mercado Pago aprovar.'}{pay.expiraEm&&!expirado?' Expira às '+new Date(pay.expiraEm).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+'.':''} A loja só aceita o pedido depois de pago.</p>
      {expirado&&<button type="button" className="catalog-button" disabled={action.busy} onClick={async()=>{const np=await action.run(()=>call('criarPagamentoOnline',{pedidoId:done.id,celular,metodo:formaPagamento}),'Novo Pix gerado.');if(np)setDone({...done,pagamento:np})}}>Gerar novo Pix</button>}
    </>:<><p className="status red">Pagamento online ainda não gerado. Sem pagamento confirmado, a loja não aceita o pedido.</p><button type="button" className="catalog-button" disabled={action.busy} onClick={async()=>{const np=await action.run(()=>call('criarPagamentoOnline',{pedidoId:done.id,celular,metodo:formaPagamento}),'Pagamento gerado.');if(np)setDone({...done,pagamento:np})}}>Gerar pagamento agora</button></>)
    :<p>Pagamento direto ao restaurante na forma escolhida{formaPagamento==='pix'?' — Pix direto não gera QR Code da plataforma; a loja combina a chave com você':''}. O restaurante vai confirmar pelo seu celular.</p>}
    </section>}
  return <section className="catalog-registration" id="cadastro"><div><h2>Seja cliente de {menu.nome}</h2><p>Cadastre-se gratuitamente e, se desejar, salve um endereço para futuras entregas.</p></div><form className="form" onSubmit={async e=>{e.preventDefault();const r=await action.run(()=>call('cadastrarClientePublico',{slug:menu.slug,...data,aceite,marketing,website}));if(r?.ok){setData({nome:'',tipoContato:'telefone',contato:'',enderecos:[],formaPagamento:''});setDone(true)}}}>
    <ContactFields data={data} setData={setData} methods={menu.pagamentos||[]}/><AddressFields max={1} addresses={data.enderecos} onChange={v=>setData(x=>({...x,enderecos:v}))}/>
    <div className="honeypot" aria-hidden="true"><label>Site<input value={website} onChange={e=>setWebsite(e.target.value)} tabIndex={-1} autoComplete="off"/></label></div>
    <label className="check"><input type="checkbox" required checked={aceite} onChange={e=>setAceite(e.target.checked)}/> Autorizo o restaurante a cadastrar meu nome, contato e os dados opcionais informados para atendimento. A administração da plataforma pode consultar registros para gestão e análise. Posso solicitar correção ou exclusão ao restaurante.</label>
    <label className="check"><input type="checkbox" checked={marketing} onChange={e=>setMarketing(e.target.checked)}/> Quero receber novidades e promoções após a confirmação do meu contato (opcional).</label>
    <small>Não informe dados de cartão, senhas ou documentos. O restaurante confirmará a titularidade do contato. Nenhuma mensagem é enviada automaticamente.</small>
    <Notice message={action.message}/><button className="catalog-button" disabled={action.busy||!aceite}>{action.busy?'Enviando…':'Enviar cadastro'}</button>
  </form></section>;
}

const savedCustomer=slug=>{try{return JSON.parse(localStorage.getItem('tc-cliente-'+slug)||'null')}catch{return null}};
function Checkout({menu,cartItems,setQty,clearCart,promos,ms}){
  const saved=savedCustomer(menu.slug);const {user,access}=useSession('cliente');const conta=useDoc('clientesConta',access?.papel==='cliente'?user?.uid:null);
  const [nome,setNome]=useState(saved?.nome||''),[celular,setCelular]=useState(saved?.celular||''),[tipoEntrega,setTipoEntrega]=useState('entrega'),
    [endereco,setEndereco]=useState(normalizeAddress(saved?.endereco)),filledFor=useRef(null),
    [formaPagamento,setFormaPagamento]=useState((menu.pagamentos||[])[0]||'pix'),[troco,setTroco]=useState(''),[observacoes,setObservacoes]=useState(''),
    [aceite,setAceite]=useState(false),[website,setWebsite]=useState(''),[quote,setQuote]=useState(null),[done,setDone]=useState(null),
    [online,setOnline]=useState(null),[payStatus,setPayStatus]=useState(''),[cupomCodigo,setCupomCodigo]=useState(''),[cupom,setCupom]=useState(null),[nota,setNota]=useState(5),[notaEntrega,setNotaEntrega]=useState(5),[comentario,setComentario]=useState(''),[history,setHistory]=useState(()=>{try{return JSON.parse(localStorage.getItem('tc-pedidos-'+menu.slug)||'[]')}catch{return []}}),action=useAction();
  // Logado: nome, celular e endereço salvo (com localização) autopreenchem,
  // sem apagar o que já foi digitado neste checkout.
  useEffect(()=>{const c=conta.item;if(c&&filledFor.current!==user?.uid){filledFor.current=user?.uid;setNome(n=>n||c.nome||'');setCelular(n=>n||c.celular||'');setEndereco(x=>mergeSavedAddress(x,c.enderecos?.[0]))}},[conta.item,user?.uid]);
  const priceOf=x=>{const item=(x.tipo==='produto'?menu.produtos:menu.combos).find(i=>i.id===x.id);if(!item)return 0;return (promotionFor(promos,x.tipo,x.id,ms)?.precoCentavos||item.precoCentavos)+(item.adicionais||[]).filter(a=>(x.adicionais||[]).includes(a.id)).reduce((n,a)=>n+a.precoCentavos,0)};
  const subtotal=cartItems.reduce((n,x)=>n+priceOf(x)*x.quantidade,0);
  const taxaPedido=quote?.taxaPedidoCentavos??299,taxaEntrega=tipoEntrega==='retirada'?0:(quote?.taxaEntregaCentavos??null);
  const desconto=cupom?.descontoCentavos||0;const total=taxaEntrega===null?null:subtotal-desconto+taxaEntrega+taxaPedido;
  useEffect(()=>{call('cotarPedidoPublico',{slug:menu.slug,tipoEntrega:'retirada'}).then(r=>{if(r){setOnline(r);if(tipoEntrega==='retirada')setQuote(r)}}).catch(()=>{})},[]);
  useEffect(()=>{if(tipoEntrega==='retirada'&&!quote&&online)setQuote(online)},[tipoEntrega,online]);
  const cotar=async()=>{const r=await action.run(()=>call('cotarPedidoPublico',{slug:menu.slug,tipoEntrega,endereco}),'Entrega calculada.');if(r){setQuote(r);setOnline(r)}return r};
  const onlineAtivo=quote?.pagamentoOnlineAtivo??online?.pagamentoOnlineAtivo,onlineMotivo=quote?.pagamentoOnlineMotivo??online?.pagamentoOnlineMotivo;
  // Polling do pagamento: confirmação vem do webhook; aqui só consulta status.
  useEffect(()=>{if(!done?.id||!['pix_online','debito_online','cartao_online'].includes(formaPagamento)||payStatus==='pago')return;const check=()=>call('consultarPedidoPublico',{slug:menu.slug,id:done.id,celular}).then(r=>{if(r?.pagamentoOnline?.status==='pago')setPayStatus('pago')}).catch(()=>{});check();const i=setInterval(check,5000);return()=>clearInterval(i)},[done?.id,formaPagamento,payStatus]);
  const submit=async e=>{e.preventDefault();
    const r=await action.run(()=>call('criarPedidoPublico',{slug:menu.slug,requestId:crypto.randomUUID(),itens:cartItems,tipoEntrega,endereco,cliente:{nome,celular},formaPagamento,trocoParaCentavos:formaPagamento==='dinheiro'&&troco?Math.round(Number(troco.replace(',','.'))*100):0,observacoes,aceite,website,cupomCodigo:cupom?cupomCodigo.trim():''}),'Pedido enviado ao restaurante!');
    if(r?.ok){try{localStorage.setItem('tc-cliente-'+menu.slug,JSON.stringify({nome,celular,endereco}));const h=[{id:r.id,totalCentavos:r.totalCentavos,em:Date.now()},...history].slice(0,10);localStorage.setItem('tc-pedidos-'+menu.slug,JSON.stringify(h));setHistory(h)}catch{}
      if(['pix_online','debito_online','cartao_online'].includes(formaPagamento)){const pay=await action.run(()=>call('criarPagamentoOnline',{pedidoId:r.id,celular,metodo:formaPagamento}),'Pagamento gerado.');setDone({...r,pagamento:pay||null})}else setDone(r);
      clearCart()}
  };
  const [track,setTrack]=useState(null);const checkStatus=async h=>{const r=await action.run(()=>call('consultarPedidoPublico',{slug:menu.slug,id:h.id,celular}),'Status atualizado.');if(r){setTrack(r);action.setMessage({text:'Pedido #'+h.id.slice(-8)+' atualizado.'})}};
  useEffect(()=>{if(!track?.id||!celular||['entregue','recusado','cancelado'].includes(track.status))return;const i=setInterval(()=>{call('consultarPedidoPublico',{slug:menu.slug,id:track.id,celular}).then(r=>r&&setTrack(r)).catch(()=>{})},15000);return()=>clearInterval(i)},[track?.id,track?.status,celular]);
  if(done)return <section className="catalog-registration" id="pedido"><h2>Pedido enviado!</h2><p>Pedido <strong>#{done.id.slice(-8)}</strong> · Total {brl(done.pagamento?.totalCentavos||done.totalCentavos)}.</p>{done.codigoEntrega&&<p><strong>PIN de entrega: {done.codigoEntrega}</strong> — informe só ao receber. Preparo estimado: {done.tempoPreparoMinutos||30} min.</p>}{done.pagamento?.invoiceUrl?<><p>Pague online para confirmar automaticamente{done.pagamento.taxaGatewayCentavos?' (inclui taxa do gateway de '+brl(done.pagamento.taxaGatewayCentavos)+')':''}:</p><a className="catalog-button" href={done.pagamento.invoiceUrl} target="_blank" rel="noreferrer">Pagar agora</a>{done.pagamento.pixCopiaCola&&<p><small>Pix copia e cola:</small><br/><code style={{wordBreak:'break-all'}}>{done.pagamento.pixCopiaCola}</code></p>}</>:(['pix_online','debito_online','cartao_online'].includes(formaPagamento)?<><p>Pagamento online ainda não gerado/concluído.</p><button type="button" className="catalog-button" disabled={action.busy} onClick={async()=>{const pay=await action.run(()=>call('criarPagamentoOnline',{pedidoId:done.id,celular,metodo:formaPagamento}),'Pagamento gerado.');if(pay)setDone({...done,pagamento:pay})}}>Pagar online agora</button><Notice message={action.message}/></>:<p>Pagamento direto ao restaurante na forma escolhida. O restaurante vai confirmar pelo seu celular.</p>)}</section>;
  return <section className="catalog-registration" id="pedido"><div><span className="checkout-kicker">🔔 Tocou, Chegou</span><h2>Finalizar compra</h2><p>Confira os itens, informe nome completo e celular. Seu endereço fica salvo para as próximas compras.</p>{access?.papel==='cliente'?<p className="status green">Comprando com sua conta Tocou, Chegou — vale em todos os restaurantes.</p>:<p><a href="/cliente">Entrar / criar conta pelo celular ou CPF</a> para comprar em todos os restaurantes com seus dados salvos.</p>}{menu.horario?.pausado&&<p className="status red">{menu.horario.mensagemPausa||'Loja pausada no momento.'}</p>}</div>
    {!cartItems.length?<p>Adicione itens do cardápio para começar.</p>:<form className="form" onSubmit={submit}>
      <h3 className="checkout-step"><span>1</span> Seus itens</h3><ul className="cart-list">{cartItems.map(x=><li key={x.tipo+x.id}><span>{x.nome}{(()=>{const item=(x.tipo==='produto'?menu.produtos:menu.combos).find(i=>i.id===x.id);return (item?.adicionais||[]).map(a=><label key={a.id} className="check"><input type="checkbox" checked={(x.adicionais||[]).includes(a.id)} onChange={e=>setQty(x.tipo,{...x,adicionais:e.target.checked?[...(x.adicionais||[]),a.id]:(x.adicionais||[]).filter(id=>id!==a.id)},x.quantidade)}/> {a.nome} +{brl(a.precoCentavos)}</label>)})()}</span><span className="qty-controls"><button type="button" onClick={()=>setQty(x.tipo,x,x.quantidade-1)}>−</button><strong>{x.quantidade}</strong><button type="button" onClick={()=>setQty(x.tipo,x,x.quantidade+1)}>+</button></span><strong>{brl(priceOf(x)*x.quantidade)}</strong></li>)}</ul>
      <h3 className="checkout-step"><span>2</span> Quem vai receber</h3><div className="form-grid">
        <label>Nome completo<input id="cliente-nome" required value={nome} onChange={e=>setNome(e.target.value)} autoComplete="name" placeholder="Nome e sobrenome"/></label>
        <label>Celular (WhatsApp)<input id="cliente-celular" required type="tel" value={celular} onChange={e=>setCelular(e.target.value)} autoComplete="tel" placeholder="(16) 99999-9999"/></label>
        <fieldset className="choice-group"><legend>Como quer receber?</legend><div className="choice-row">{[['entrega','🛵 Entrega'],['retirada','🏪 Retirada']].map(([v,l])=><label key={v} className={'choice-card'+(tipoEntrega===v?' selected':'')}><input type="radio" name="tipoEntrega" value={v} checked={tipoEntrega===v} onChange={()=>{setTipoEntrega(v);setQuote(null)}}/>{l}</label>)}</div></fieldset>
        <fieldset className="choice-group"><legend>Forma de pagamento</legend>
          {onlineAtivo?<><p><strong>Pagar agora online (Mercado Pago, confirmação automática):</strong></p><div className="choice-row">{['pix_online','debito_online','cartao_online'].map(p=><label key={p} className={'choice-card'+(formaPagamento===p?' selected':'')}><input type="radio" name="formaPagamento" value={p} checked={formaPagamento===p} onChange={()=>setFormaPagamento(p)}/>{paymentLabels[p]}</label>)}</div></>
          :online&&<p className="status amber">Pagamento online indisponível nesta loja agora{onlineMotivo==='loja_nao_conectada'?' (loja ainda não conectou o Mercado Pago)':' (desligado pela plataforma)'}. Pix abaixo é direto ao restaurante e não gera QR Code.</p>}
          <p><strong>Pagar direto ao restaurante:</strong></p><div className="choice-row">{((menu.pagamentos||[]).length?menu.pagamentos:['pix','dinheiro']).map(p=><label key={p} className={'choice-card'+(formaPagamento===p?' selected':'')}><input type="radio" name="formaPagamento" value={p} checked={formaPagamento===p} onChange={()=>setFormaPagamento(p)}/>{paymentLabels[p]}</label>)}</div></fieldset>
        {formaPagamento==='dinheiro'&&<label>Troco para (R$, opcional)<input inputMode="decimal" value={troco} onChange={e=>setTroco(e.target.value)} placeholder="100,00"/></label>}
      </div>
      {tipoEntrega==='entrega'&&<><h3 className="checkout-step"><span>3</span> Endereço de entrega</h3><div className="form-grid">
        <label>Endereço de entrega (escolha na lista para salvar a localização)<AddressInput value={endereco.texto} placeholder="Digite rua e bairro e escolha na lista" onChange={v=>{setEndereco(x=>({...x,texto:v,lat:null,lng:null}));setQuote(null)}} onSelect={sel=>{setEndereco(x=>addressFromPlace(sel,x));setQuote(null)}}/></label>
        <label>Número<input required value={endereco.numero} onChange={e=>{setEndereco(x=>({...x,numero:e.target.value}));setQuote(null)}}/></label>
        <label>Complemento (apto, bloco, referência)<input value={endereco.complemento} onChange={e=>setEndereco(x=>({...x,complemento:e.target.value}))}/></label>
        <label>Bairro<input value={endereco.bairro} onChange={e=>setEndereco(x=>({...x,bairro:e.target.value}))}/></label>
        <label>Cidade/UF<input value={[endereco.cidade,endereco.uf].filter(Boolean).join('/')} onChange={e=>{const [cidade,uf]=e.target.value.split('/');setEndereco(x=>({...x,cidade:(cidade||'').trim(),uf:(uf||'').trim().toUpperCase()}))}} placeholder="São Carlos/SP"/></label>
        <label>CEP<input value={endereco.cep} onChange={e=>setEndereco(x=>({...x,cep:e.target.value}))}/></label>
        {endereco.texto&&!hasCoords(endereco)&&<small>⚠️ Escolha seu endereço na lista do Google para salvar a localização certinha da entrega. Dá para comprar digitando, mas a rota fica menos precisa.</small>}
        {hasCoords(endereco)&&<small>✓ Localização do endereço salva — taxa e rota do motoboy usam este ponto.</small>}
      </div></>}
      <label>Observações do pedido<textarea maxLength={300} value={observacoes} onChange={e=>setObservacoes(e.target.value)}/></label>
      <div className="honeypot" aria-hidden="true"><label>Site<input value={website} onChange={e=>setWebsite(e.target.value)} tabIndex={-1} autoComplete="off"/></label></div>
      <label className="check"><input type="checkbox" required checked={aceite} onChange={e=>setAceite(e.target.checked)}/> Autorizo salvar meu nome, celular e endereço para atendimento e próximas compras neste restaurante.</label>
      <h3 className="checkout-step"><span>{tipoEntrega==='entrega'?4:3}</span> Resumo</h3><div className="form-grid"><label>Cupom de desconto (opcional)<input value={cupomCodigo} onChange={e=>{setCupomCodigo(e.target.value.toUpperCase());setCupom(null)}} placeholder="BEMVINDO10"/></label>
      <button type="button" className="catalog-button compact" disabled={action.busy||!cupomCodigo.trim()} onClick={async()=>{const r=await action.run(()=>call('validarCupomPublico',{slug:menu.slug,codigo:cupomCodigo,subtotalCentavos:subtotal}));if(r?.ok){setCupom(r);action.setMessage({text:'Cupom aplicado: −'+brl(r.descontoCentavos)+' nos produtos.'})}}}>Aplicar cupom</button></div>
      <div className="cart-totals"><span>Produtos <strong>{brl(subtotal)}</strong></span>{desconto>0&&<span>Cupom {cupom.codigo} <strong>−{brl(desconto)}</strong></span>}<span>Entrega <strong>{taxaEntrega===null?'calcular':brl(taxaEntrega)}</strong></span><span>Taxa do pedido <strong>{brl(taxaPedido)}</strong></span><span>Total <strong>{total===null?'—':brl(total)}</strong></span></div>
      <Notice message={action.message}/>
      <div className="toolbar">{tipoEntrega==='entrega'&&taxaEntrega===null&&<button type="button" className="catalog-button" disabled={action.busy} onClick={cotar}>Calcular entrega</button>}
      <button className="catalog-button" disabled={action.busy||!aceite||total===null}>{action.busy?'Enviando…':['pix_online','debito_online','cartao_online'].includes(formaPagamento)?'Enviar pedido e pagar':'Enviar pedido'}</button></div>
      <small>{['pix_online','debito_online','cartao_online'].includes(formaPagamento)?'Você paga no Mercado Pago (Pix com QR Code nesta tela; cartão no checkout oficial). Não informe dados de cartão aqui.':'Pagamento direto ao restaurante, sem cobrança da plataforma.'}</small>
    </form>}
    {history.length>0&&<div><h3>Meus pedidos neste restaurante</h3><h3 className="checkout-step"><span>1</span> Seus itens</h3><ul className="cart-list">{history.map(h=><li key={h.id}><span>#{h.id.slice(-8)} · {brl(h.totalCentavos)}</span><button type="button" className="catalog-button compact" disabled={action.busy||!celular} onClick={()=>checkStatus(h)}>Ver status</button></li>)}</ul>{!celular&&<small>Informe seu celular acima para consultar o status.</small>}{track&&<div className="order-timeline"><h3>Acompanhamento</h3>{track.timeline?.map(e=><p key={e.status} className={e.concluida?'done':''}>{e.concluida?'✓':'○'} {{novo:'Pedido recebido',aceito:'Aceito pela loja',preparando:'Em preparo',pronto:'Pronto',saiu_para_entrega:'Saiu para entrega',entregue:'Entregue'}[e.status]}{e.em?' · '+new Date(e.em).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):''}</p>)}{['pix_online','debito_online','cartao_online'].includes(track.formaPagamento)&&track.pagamentoOnline?.status!=='pago'&&<button type="button" className="catalog-button compact" disabled={action.busy} onClick={async()=>{const pay=await action.run(()=>call('criarPagamentoOnline',{pedidoId:track.id,celular,metodo:track.formaPagamento}),'Pagamento gerado.');if(pay?.invoiceUrl)window.open(pay.invoiceUrl,'_blank')}}>Pagar online agora</button>}{track.pagamentoOnline?.status==='pago'&&<p className="status green">✓ Pagamento online confirmado</p>}{track.codigoEntrega&&<p><strong>PIN de entrega: {track.codigoEntrega}</strong> — informe só ao receber.</p>}
      {track.motoboyLocal&&<><h4>Motoboy a caminho (posição aproximada)</h4><MapPanel height={260} presence={[track.motoboyLocal]} establishments={track.lojaLocal?[{nome:menu.nome,cerca:{...track.lojaLocal,raio:80}}]:[]} draft={track.destinoLocal?{...track.destinoLocal,raio:60}:null}/><small>Posição atualizada há instantes; some quando ficar antiga.</small></>}
      {track.temFotoEntrega&&track.entregaId&&<button type="button" className="catalog-button compact" disabled={action.busy} onClick={async()=>{const r=await action.run(()=>call('obterFotoEntrega',{id:track.entregaId,celular}));if(r?.url)window.open(r.url,'_blank')}}>Ver foto da entrega</button>}
      {track.status==='entregue'&&!track.avaliado&&<div><h4>Avalie seu pedido</h4>
        <label>Loja <select value={nota} onChange={e=>setNota(Number(e.target.value))}>{[5,4,3,2,1].map(n=><option key={n} value={n}>{'★'.repeat(n)} ({n})</option>)}</select></label>
        <label>Entrega <select value={notaEntrega} onChange={e=>setNotaEntrega(Number(e.target.value))}>{[5,4,3,2,1].map(n=><option key={n} value={n}>{'★'.repeat(n)} ({n})</option>)}</select></label>
        <label>Comentário (opcional)<input maxLength={300} value={comentario} onChange={e=>setComentario(e.target.value)}/></label>
        <button type="button" className="catalog-button compact" disabled={action.busy} onClick={async()=>{const r=await action.run(()=>call('avaliarPedidoPublico',{id:track.id,celular,nota,notaEntrega,comentario}));if(r?.ok)setTrack({...track,avaliado:true})}}>Enviar avaliação</button></div>}
      {track.avaliado&&<p>✓ Avaliação registrada. Obrigado!</p>}</div>}</div>}
  </section>;
}
export function CatalogView({menu,preview=false}){
  const [filter,setFilter]=useState('todos'),[search,setSearch]=useState(''),ms=useMenuClock();
  const [cart,setCart]=useState(()=>{try{return JSON.parse(localStorage.getItem('tc-cart-'+menu.slug)||'{}')}catch{return {}}});
  const [added,setAdded]=useState(null);
  const setQty=(type,item,q)=>setCart(c=>{const k=type+':'+item.id,n={...c};if(q<=0)delete n[k];else n[k]={tipo:type,id:item.id,nome:item.nome,quantidade:Math.min(50,q),adicionais:item.adicionais||c[k]?.adicionais||[],observacao:item.observacao||c[k]?.observacao||''};try{localStorage.setItem('tc-cart-'+menu.slug,JSON.stringify(n))}catch{}return n});
  const cartItems=Object.values(cart);
  const goCheckout=()=>{setAdded(null);document.getElementById('pedido')?.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(()=>{const n=document.getElementById('cliente-nome'),c=document.getElementById('cliente-celular');(n&&!n.value?n:c||n)?.focus({preventScroll:true})},450)};
  const handleQty=(type,item,q)=>{const prev=cart[type+':'+item.id]?.quantidade||0;setQty(type,item,q);if(q>prev)setAdded({nome:item.nome})};
  const activeDeals=(menu.promocoes||[]).filter(x=>promotionActive(x,ms));
  const categories=[...new Set((menu.produtos||[]).map(x=>x.categoria))];
  const tabs=[['todos','Todos'],...(activeDeals.length?[['promocoes','Promoções']]:[]),...((menu.combos||[]).length?[['combos','Combos']]:[]),...categories.map(x=>['cat:'+x,x])];
  const match=(x,type)=>[x.nome,x.descricao,x.categoria,...(x.componentes||[]).map(c=>c.nome)].join(' ').toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))&&(filter==='todos'||(filter==='combos'&&type==='combo')||(filter==='cat:'+x.categoria&&type==='produto')||(filter==='promocoes'&&!!promotionFor(activeDeals,type,x.id,ms)));
  const products=(menu.produtos||[]).filter(p=>match(p,'produto')),combos=(menu.combos||[]).filter(p=>match(p,'combo'));
  const producaoAtiva=preview||menu.producaoAtiva===true;
  const cartCount=cartItems.reduce((n,x)=>n+x.quantidade,0);
  const cartSubtotal=cartItems.reduce((n,x)=>{const item=(x.tipo==='produto'?menu.produtos:menu.combos||[]).find(i=>i.id===x.id);return n+(item?(promotionFor(activeDeals,x.tipo,x.id,ms)?.precoCentavos||item.precoCentavos)*x.quantidade:0)},0);
  const accent=/^#[a-f0-9]{6}$/i.test(menu.cor||'')?menu.cor:'#B64324';
  return <main className="catalog" style={{'--catalog-accent':accent,'--catalog-on-accent':accentText(accent)}}>
    <header className="catalog-hero">
      {menu.capaUrl&&<img className="catalog-cover" src={menu.capaUrl} alt="" fetchPriority="high"/>}
      <div className="catalog-hero-shade"/><div className="catalog-brand"><div className="catalog-logo">{menu.logoUrl?<img src={menu.logoUrl} alt=""/>:<Initial name={menu.nome}/>}</div><div><span className="catalog-kicker">Cardápio digital</span><h1>{menu.nome}</h1>{menu.descricao&&<p>{menu.descricao}</p>}{menu.avaliacaoTotal>0&&<p>★ {menu.avaliacaoMedia} · {menu.avaliacaoTotal} avaliação(ões)</p>}</div></div>
    </header>
    <div className="catalog-inner">
      {!producaoAtiva&&<section className="catalog-offers"><div><span>Loja em ativação</span><h2>Pedidos em breve por aqui</h2><p>Você pode consultar o cardápio, mas esta loja ainda não está recebendo pedidos pelo Tocou, Chegou.</p></div></section>}
      <div className="catalog-meta">{(menu.pagamentos||[]).length>0&&<div><strong>Formas de pagamento</strong><div className="payment-chips">{menu.pagamentos.map(p=><span key={p}>{paymentLabels[p]}</span>)}</div></div>}{menu.contato&&<a className="catalog-contact" href={preview?undefined:'tel:+'+menu.contato}>Contato do restaurante</a>}{producaoAtiva&&menu.cadastroClientes&&!preview&&<a className="catalog-button compact" href="#cadastro">Fazer cadastro</a>}</div>
      {activeDeals.length>0&&<section className="catalog-offers"><div><span>Ofertas disponíveis</span><h2>Promoções do dia</h2></div><button type="button" className="catalog-button compact" onClick={()=>setFilter('promocoes')}>Ver ofertas</button></section>}
      <div className="catalog-controls"><h2>Nosso cardápio</h2><input type="search" aria-label="Buscar no cardápio" placeholder="Buscar produto ou combo" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      <nav className="catalog-tabs" aria-label="Categorias">{tabs.map(([k,label])=><button key={k} type="button" aria-pressed={filter===k} className={filter===k?'selected':''} onClick={()=>setFilter(k)}>{label}</button>)}</nav>
      {combos.length>0&&<section className="catalog-section"><h2>Combos</h2><div className="food-grid">{combos.map(item=><FoodCard key={item.id} item={item} type="combo" promos={activeDeals} ms={ms} qty={!producaoAtiva?0:cart['combo:'+item.id]?.quantidade||0} onQty={!producaoAtiva?null:q=>handleQty('combo',item,q)}/>)}</div></section>}
      {categories.filter(c=>products.some(p=>p.categoria===c)).map(c=><section className="catalog-section" key={c}><h2>{c}</h2><div className="food-grid">{products.filter(p=>p.categoria===c).sort((a,b)=>Number(b.destaque)-Number(a.destaque)).map(item=><FoodCard key={item.id} item={item} type="produto" promos={activeDeals} ms={ms} qty={!producaoAtiva?0:cart['produto:'+item.id]?.quantidade||0} onQty={!producaoAtiva?null:q=>handleQty('produto',item,q)}/>)}</div></section>)}
      {!products.length&&!combos.length&&<section className="catalog-empty"><h3>Nenhum item encontrado</h3><p>Experimente outra categoria ou pesquisa.</p><button type="button" className="catalog-button compact" onClick={()=>{setSearch('');setFilter('todos')}}>Ver todos</button></section>}
      {producaoAtiva&&!preview&&<Checkout menu={menu} cartItems={cartItems} setQty={setQty} clearCart={()=>{setCart({});try{localStorage.removeItem('tc-cart-'+menu.slug)}catch{}}} promos={activeDeals} ms={ms}/>}
      {producaoAtiva&&menu.cadastroClientes&&!preview&&<PublicCustomerForm menu={menu}/>}
      <footer className="catalog-footer">{menu.nome} · Cardápio online por Tocou, Chegou{!preview&&<small>Preços e disponibilidade informados pelo restaurante. Não há cobrança pelo acesso ao cardápio.</small>}</footer>
    </div>
    {producaoAtiva&&!preview&&cartCount>0&&!added&&<button type="button" className="cart-fab" onClick={goCheckout} aria-label={'Ver carrinho com '+cartCount+' itens'}><span>🛒 {cartCount} {cartCount===1?'item':'itens'}</span><strong>{brl(cartSubtotal)}</strong><span>Concluir compra →</span></button>}
    {producaoAtiva&&!preview&&added&&<div className="added-overlay" onClick={()=>setAdded(null)}><div className="added-sheet" role="dialog" aria-modal="true" aria-label="Item adicionado" onClick={e=>e.stopPropagation()}>
      <p className="added-ok">✓ Adicionado ao carrinho</p><h3>{added.nome}</h3>
      <p className="added-total">{cartCount} {cartCount===1?'item':'itens'} · {brl(cartSubtotal)}</p>
      <button type="button" className="catalog-button added-main" onClick={goCheckout}>Concluir compra</button>
      <button type="button" className="added-secondary" onClick={()=>setAdded(null)}>Adicionar mais itens</button>
    </div></div>}
  </main>;
}
export function PublicMenu(){
  const {slug}=useParams(),valid=/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(slug||''),state=useDoc('cardapiosPublicos',valid?slug:null),ms=useMenuClock();
  const available=state.item?.publicado===true;
  useEffect(()=>{document.title=available?state.item.nome+' · Cardápio digital':'Cardápio · Tocou, Chegou';return()=>{document.title='Tocou, Chegou'}},[available,state.item?.nome]);
  if(valid&&state.loading)return <main className="center"><div className="spinner"/><p>Carregando cardápio…</p></main>;
  if(!valid||state.error||!available)return <main className="center"><section className="panel blocked"><h1>Cardápio indisponível</h1><p>Este link não está ativo no momento. Consulte o restaurante.</p></section></main>;
  return <CatalogView menu={state.item}/>;
}
