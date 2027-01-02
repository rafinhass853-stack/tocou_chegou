import React,{useEffect,useRef,useState,Suspense,lazy} from 'react';
import {useSession,logout,call,useRecords,useDoc,brl,statusLabel} from '../services';
import {maskPhone,maskPlate,maskDocumentPartial} from '../credentials';
import {Login} from './Auth';
import {enablePush} from '../push';
import {LogoMark} from '../components/Logo';
import {summarizeCourier,courierCsv,downloadCsv} from '../panelInsights';
// Mapa sob demanda: o PWA abre sem baixar o módulo de mapas.
const CourierMap=lazy(()=>import('../components/Maps').then(m=>({default:m.CourierMap})));
import {courierRoute,courierStageLabel} from '../courierMap';
import {saveOnlineIntent,clearOnlineIntent,readOnlineIntent} from '../presence';

export function Motoboy(){
  const {loading,user,access}=useSession('motoboy');
  const [tab,setTab]=useState('inicio'),[online,setOnline]=useState(false),[sharing,setSharing]=useState(false),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[rejected,setRejected]=useState([]),[proof,setProof]=useState(''),[foto,setFoto]=useState(null),[install,setInstall]=useState(null),[position,setPosition]=useState(null),[geoMsg,setGeoMsg]=useState('');
  const pos=useRef(null),watch=useRef(null),beat=useRef(null),sharingRef=useRef(false),lastPub=useRef(0),lastSentPos=useRef(null),resumed=useRef(false),onlineRef=useRef(false);
  const proprio=access?.papel==='motoboy_proprio';
  const perfil=useDoc(proprio?'motoboysProprios':'motoboys',access?.entidadeId||null);
  const offers=useRecords('ofertas','','','criadoEm',50,online&&!proprio&&!!user);
  const deliveries=useRecords('entregasMotoboy','motoboyUid',user?.uid||'x','criadoEm',100,!!user);
  const ledger=useRecords('lancamentos','motoboyUid',user?.uid||'x','criadoEm',100,!!user&&!proprio);const repasses=useRecords('repassesMotoboy','motoboyUid',user?.uid||'x','criadoEm',100,!!user&&!proprio);
  const current=deliveries.items.find(x=>['aceita','coletada','em_transporte'].includes(x.status));
  const mapsUrl=address=>`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address||'')}`;
  useEffect(()=>{const h=e=>{e.preventDefault();setInstall(e)};window.addEventListener('beforeinstallprompt',h);return()=>window.removeEventListener('beforeinstallprompt',h)},[]);
  // GPS local para o mapa desde a abertura; publicar a posição para a
  // operação continua sendo o botão "Compartilhar posição" (sharingRef).
  useEffect(()=>{
    if(!access||!['motoboy','motoboy_proprio'].includes(access.papel))return;
    if(!navigator.geolocation){setGeoMsg('GPS não disponível neste aparelho. O mapa abre na região de São Carlos e os botões de navegação continuam valendo.');return;}
    watch.current=navigator.geolocation.watchPosition(p=>{
      const pt={lat:p.coords.latitude,lng:p.coords.longitude};
      pos.current=pt;setPosition({...pt,heading:p.coords.heading,accuracy:p.coords.accuracy});setGeoMsg('');
      if(sharingRef.current){const moved=!lastSentPos.current||Math.abs(pt.lat-lastSentPos.current.lat)+Math.abs(pt.lng-lastSentPos.current.lng)>0.00045;if(moved&&Date.now()-lastPub.current>20000)publish().catch(()=>{})}
    },e=>{
      setGeoMsg(e.code===1?'Permissão de localização negada. Ative a localização deste site no navegador para ver você no mapa e compartilhar sua posição; sem isso, use os botões de navegação dos endereços.':'Não consegui obter sua localização agora (sinal de GPS). O mapa continua disponível e os botões de navegação também.');
      if(e.code===1){sharingRef.current=false;setSharing(false);}
    },{enableHighAccuracy:true,maximumAge:10000,timeout:20000});
    return()=>{if(watch.current!=null)navigator.geolocation.clearWatch(watch.current);watch.current=null};
  },[access?.papel]);
  useEffect(()=>()=>{clearInterval(beat.current)},[]);
  async function run(fn){if(busy)return;setBusy(true);setMsg('');try{return await fn()}catch(e){setMsg(e.message)}finally{setBusy(false)}}
  async function publish(force=false){if(!force&&Date.now()-lastPub.current<30000)return;lastPub.current=Date.now();lastSentPos.current=pos.current;await call('atualizarPresenca',{online:true,compartilhar:sharingRef.current&&!!pos.current,...(sharingRef.current&&pos.current?pos.current:{})});if(user?.uid)saveOnlineIntent(localStorage,user.uid,sharingRef.current)}
  function startBeat(){clearInterval(beat.current);beat.current=setInterval(()=>{if(!document.hidden)publish(true).catch(()=>{})},45000)}
  async function goOnline(retomarSharing=false){await run(async()=>{await call('atualizarPresenca',{online:true,compartilhar:false});onlineRef.current=true;setOnline(true);startBeat();if(user?.uid)saveOnlineIntent(localStorage,user.uid,retomarSharing);if(retomarSharing){sharingRef.current=true;setSharing(true);if(user?.uid)saveOnlineIntent(localStorage,user.uid,true);if(pos.current)publish(true).catch(()=>{})}enablePush().then(r=>{if(!r.ok)setMsg(r.mensagem)}).catch(()=>{})})}
  async function goOffline(){clearInterval(beat.current);sharingRef.current=false;setSharing(false);onlineRef.current=false;setOnline(false);if(user?.uid)clearOnlineIntent(localStorage,user.uid);try{await call('atualizarPresenca',{online:false})}catch{}}
  // Refresh/reabrir o PWA: se ficou online, continua online (até 12h);
  // sem heartbeat a presença no servidor expira em 2 min para ofertas.
  useEffect(()=>{
    if(!user?.uid||!access||access.ativo!==true||!['motoboy','motoboy_proprio'].includes(access.papel)||resumed.current)return;
    resumed.current=true;
    const intent=readOnlineIntent(localStorage,user.uid);
    if(intent){setMsg('Você estava online — disponibilidade retomada.');goOnline(intent.sharing)}
  },[user?.uid,access?.papel,access?.ativo]);
  useEffect(()=>{
    const wake=()=>{if(onlineRef.current&&document.visibilityState==='visible')publish().catch(()=>{})};
    document.addEventListener('visibilitychange',wake);window.addEventListener('focus',wake);window.addEventListener('online',wake);
    return()=>{document.removeEventListener('visibilitychange',wake);window.removeEventListener('focus',wake);window.removeEventListener('online',wake)};
  },[user?.uid]);
  function share(){
    if(sharing){sharingRef.current=false;setSharing(false);if(user?.uid)saveOnlineIntent(localStorage,user.uid,false);run(()=>call('atualizarPresenca',{online:true,compartilhar:false}));return}
    if(!navigator.geolocation){setMsg('GPS não disponível neste aparelho.');return}
    sharingRef.current=true;setSharing(true);if(user?.uid)saveOnlineIntent(localStorage,user.uid,true);
    if(pos.current)publish(true).catch(()=>{});
    else navigator.geolocation.getCurrentPosition(p=>{const pt={lat:p.coords.latitude,lng:p.coords.longitude};pos.current=pt;setPosition({...pt,heading:p.coords.heading,accuracy:p.coords.accuracy});setGeoMsg('');publish(true).catch(()=>{})},e=>{sharingRef.current=false;setSharing(false);setMsg(e.code===1?'Permissão de localização negada. Ative a localização deste site no navegador para compartilhar sua posição.':'Não consegui obter sua localização agora (sinal de GPS).');},{enableHighAccuracy:true,timeout:20000});
  }
  const route=courierRoute(current),stageLabel=current?courierStageLabel(current.status):'';
  const mapa=<><Suspense fallback={<div className="moto-map" style={{height:tab==='inicio'?340:300}} aria-label="Carregando mapa"/>}><CourierMap position={position} route={route} stageLabel={stageLabel} height={tab==='inicio'?340:300}/></Suspense>{geoMsg&&<p className="moto-msg" role="alert">{geoMsg}</p>}{!position&&!geoMsg&&<p className="muted">Buscando sua localização…</p>}</>;
  if(loading)return <main className="moto"><p>Verificando acesso…</p></main>;
  if(!user)return <Login contexto="motoboy"/>;
  if(!access||access.ativo!==true||!['motoboy','motoboy_proprio'].includes(access.papel))return <main className="moto"><section className="moto-card"><h1>Acesso não habilitado</h1><p>Solicite o vínculo da sua conta.</p><button className="btn" onClick={()=>logout('motoboy')}>Sair</button></section></main>;
  const next={aceita:'coletada',coletada:'em_transporte',em_transporte:'entregue'};
  const nextLabel={aceita:'Confirmar coleta',coletada:'Iniciar transporte',em_transporte:'Confirmar entrega'};
  return <main className="moto">
    <header className="moto-head"><LogoMark size={46}/><div className="moto-head-text"><strong>Tocou, Chegou</strong><small>{access.nome}{proprio?' · entrega própria':''}</small></div><button className="btn secondary" onClick={async()=>{await goOffline();logout('motoboy')}}>Sair</button></header>
    {msg&&<p className="moto-msg" role="alert">{msg}</p>}{(offers.error||deliveries.error)&&<p className="moto-msg" role="alert">Não foi possível carregar ofertas/entregas. Verifique a conexão e recarregue.</p>}
    {install&&<button className="btn moto-install" onClick={async()=>{install.prompt();await install.userChoice;setInstall(null)}}>Instalar app na tela inicial</button>}
    {tab==='inicio'&&<section className="moto-card"><h1>{online?'Disponível':'Indisponível'}</h1>{mapa}<p>{online?'Online: atualizar a página ou reabrir o app mantém você disponível. Sem sinal por 2 minutos, você sai das ofertas até voltar.':proprio?'Fique online para a loja acompanhar sua entrega.':'Fique online para receber ofertas.'}</p>
      <button className="btn" disabled={busy} onClick={online?goOffline:goOnline}>{online?'Ficar offline':'Ficar online'}</button>
      {online&&<button className="btn secondary" onClick={share}>{sharing?'Parar de compartilhar posição':'Compartilhar posição (GPS)'}</button>}
      <p>{current?'Entrega em andamento: '+statusLabel[current.status]:'Sem entrega em andamento.'}</p>{perfil.item&&<p><small>Login: {maskPhone(perfil.item.celularNorm||perfil.item.celular)}{perfil.item.placa?' · Placa '+maskPlate(perfil.item.placa):''}{(perfil.item.cpf||perfil.item.documentoNorm)?' · CPF '+maskDocumentPartial(perfil.item.cpf||perfil.item.documentoNorm):''}</small></p>}
      <button className="btn secondary" onClick={()=>setTab(current||proprio?'entrega':'ofertas')}>{current?'Abrir entrega':proprio?'Ver entrega':'Ver ofertas'}</button></section>}
    {tab==='ofertas'&&<section><h1>Ofertas</h1>{proprio?<p>Entrega própria: as entregas chegam direto da sua loja, sem ofertas.</p>:!online?<p>Ative a disponibilidade na tela Início.</p>:offers.items.filter(o=>!rejected.includes(o.id)).map(o=><article className="moto-card" key={o.id}><h2>{o.estabelecimentoNome}</h2><p>{o.cidade} · {o.distanciaMetros?(o.distanciaMetros/1000).toFixed(1)+' km · ':''}{o.paradas} parada(s)</p><p>Você recebe</p><strong className="moto-amount">{brl(o.repasseCentavos)}</strong>
      <button className="btn" disabled={busy||!!current} onClick={()=>run(async()=>{await call('aceitarEntrega',{id:o.id});setTab('entrega')})}>Aceitar oferta</button>
      <button className="btn secondary" onClick={()=>setRejected(x=>[...x,o.id])}>Recusar</button></article>)}
      {online&&!proprio&&!offers.loading&&!offers.items.filter(o=>!rejected.includes(o.id)).length&&<p>Nenhuma oferta disponível.</p>}</section>}
    {tab==='entrega'&&<section><h1>Entrega atual</h1>{!current?<><p>Nenhuma entrega em andamento.</p>{mapa}</>:<article className="moto-card"><h2>{statusLabel[current.status]}</h2>{mapa}<p><strong>Coleta:</strong> {current.coleta}</p><a className="btn secondary" href={mapsUrl(current.coleta)} target="_blank" rel="noreferrer">Abrir coleta no mapa</a>
      {current.destinos?.map((x,i)=><div className="moto-stop" key={i}><p><strong>Destino {i+1}:</strong> {x}</p><a className="btn secondary" href={mapsUrl(x)} target="_blank" rel="noreferrer">Abrir destino {i+1} no mapa</a></div>)}
      {current.observacoes&&<p>{current.observacoes}</p>}
      {!proprio&&current.repasseCentavos!=null&&<><p>Você recebe</p><strong className="moto-amount">{brl(current.repasseCentavos)}</strong></>}
      {current.status==='em_transporte'&&<><input value={proof} onChange={e=>setProof(e.target.value)} placeholder="PIN de entrega do cliente (6 dígitos; antigos: 4)" inputMode="numeric" autoComplete="one-time-code" maxLength={6}/>
      <label>Foto de comprovação da entrega (opcional)<input type="file" accept="image/jpeg,image/webp" capture="environment" onChange={e=>{const f=e.target.files?.[0];if(!f){setFoto(null);return}const img=new Image();img.onload=()=>{const c=document.createElement('canvas'),sc=Math.min(1,1280/Math.max(img.width,img.height));c.width=Math.round(img.width*sc);c.height=Math.round(img.height*sc);c.getContext('2d').drawImage(img,0,0,c.width,c.height);setFoto({base64:c.toDataURL('image/jpeg',.72),mime:'image/jpeg'});URL.revokeObjectURL(img.src)};img.onerror=()=>setMsg('Foto inválida.');img.src=URL.createObjectURL(f)}}/></label>{foto&&<><small>Foto pronta (comprimida) para enviar.</small><button type="button" className="btn secondary" onClick={()=>setFoto(null)}>Remover foto</button></>}</>}
      <button className="btn" disabled={busy||(current.status==='em_transporte'&&!/^\d{4,6}$/.test(proof.trim())&&current.pedidoId)} onClick={()=>run(async()=>{await call('avancarEntrega',{id:current.id,status:next[current.status],comprovacao:proof,codigoEntrega:/^\d{4,6}$/.test(proof.trim())?proof.trim():'',...(foto&&next[current.status]==='entregue'?{fotoBase64:foto.base64,fotoMime:foto.mime}:{})});setProof('');setFoto(null)})}>{nextLabel[current.status]}</button></article>}</section>}
    {tab==='historico'&&<section><h1>Histórico</h1>{(()=>{const ins=summarizeCourier(deliveries.items,repasses.items);const hist=deliveries.items.filter(x=>['entregue','cancelada'].includes(x.status));return <><p role="status">Hoje: <strong>{ins.entreguesHoje} entrega(s)</strong>{!proprio&&<> · você recebe <strong>{brl(ins.liquidoHojeCentavos)}</strong></>} · 7 dias: <strong>{ins.entregues7} entrega(s)</strong>{!proprio&&<> · <strong>{brl(ins.liquido7Centavos)}</strong></>} <small>(janela: até 100 entregas carregadas{proprio?'; entrega própria sem valor na tela':'; valores são só o seu líquido'})</small></p>{deliveries.loading?<p role="status">Carregando histórico…</p>:deliveries.error?<p role="alert">Não foi possível carregar o histórico. Verifique a conexão e recarregue.</p>:!hist.length?<p>Nenhuma entrega concluída ou cancelada ainda. Quando concluir uma, ela aparece aqui.</p>:<button type="button" className="btn secondary" onClick={()=>downloadCsv('meu-historico.csv',courierCsv(deliveries.items,v=>v?.toDate?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(v.toDate()):'—'))}>Exportar meu histórico (CSV)</button>}</>})()}{!proprio&&<p>Repasses: <strong>{brl(repasses.items.reduce((s,x)=>s+(x.valorCentavos||0),0))}</strong> · pendentes {brl(repasses.items.filter(x=>x.status==='pendente').reduce((s,x)=>s+(x.valorCentavos||0),0))} · enviados {brl(repasses.items.filter(x=>['enviado','pago'].includes(x.status)).reduce((s,x)=>s+(x.valorCentavos||0),0))} (Pix na sua chave cadastrada; até 100 repasses carregados)</p>}
      {deliveries.items.filter(x=>['entregue','cancelada'].includes(x.status)).map(r=><article className="moto-card" key={r.id}><h2>{r.estabelecimentoNome}</h2><p>{statusLabel[r.status]}</p>{!proprio&&r.repasseCentavos!=null&&<p>Você recebe: {brl(r.repasseCentavos)}</p>}</article>)}</section>}
    <nav className="moto-tabs">{(proprio?[['inicio','Início'],['entrega','Entrega'],['historico','Histórico']]:[['inicio','Início'],['ofertas','Ofertas'],['entrega','Entrega'],['historico','Histórico']]).map(([k,l])=><button key={k} aria-pressed={tab===k} className={tab===k?'active':''} onClick={()=>setTab(k)}>{l}</button>)}</nav>
  </main>;
}
