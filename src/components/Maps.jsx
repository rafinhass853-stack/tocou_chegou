import React,{useEffect,useRef,useState} from 'react';
import {Button,Field} from './UI';
import {courierMarkerIcon} from '../courierIcon.js';
import {storeMarkerIcon} from '../storeIcon.js';
let loadPromise,authFailed=false;
function onAuthFailure(cb){const h=()=>cb();window.addEventListener('tc-maps-auth-failure',h);if(authFailed)cb();return()=>window.removeEventListener('tc-maps-auth-failure',h);}
function loadMaps(){
  if(window.google?.maps?.Map)return Promise.resolve(window.google.maps);
  if(loadPromise)return loadPromise;
  const key=import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if(!key)return Promise.reject(new Error('Google Maps não configurado.'));
  loadPromise=new Promise((resolve,reject)=>{
    window.gm_authFailure=()=>{authFailed=true;window.dispatchEvent(new Event('tc-maps-auth-failure'))};
    const s=document.createElement('script');s.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(key)+'&libraries=places,marker&v=weekly&loading=async&callback=tcMapsReady';
    window.tcMapsReady=()=>{delete window.tcMapsReady;resolve(window.google.maps)};
    s.onerror=()=>{s.remove();delete window.tcMapsReady;loadPromise=null;reject(new Error('Falha ao carregar Google Maps.'))};
    document.head.appendChild(s);
  });
  return loadPromise;
}
const validPoint=p=>p?.lat!=null&&p?.lng!=null&&Number.isFinite(Number(p.lat))&&Number.isFinite(Number(p.lng));
const mapPoint=p=>({lat:Number(p.lat),lng:Number(p.lng)});
export function MapPanel({establishments=[],presence=[],draft,onClick,height=440,storePin}){
  const el=useRef(null),mref=useRef(null),fitted=useRef(false),[map,setMap]=useState(null),[error,setError]=useState('');
  useEffect(()=>onAuthFailure(()=>setError('Google Maps recusou a chave (autenticação). Confira sites liberados e APIs Places/Maps na chave.')),[]);
  useEffect(()=>{let alive=true;loadMaps().then(g=>{
    if(!alive||!el.current)return;
    const dc=validPoint(draft)?mapPoint(draft):Array.isArray(draft?.pontos)&&validPoint(draft.pontos[0])?mapPoint(draft.pontos[0]):null;const m=new g.Map(el.current,{center:dc||{lat:-22.0175,lng:-47.8908},zoom:dc?15:13,mapTypeId:'hybrid',streetViewControl:false,mapTypeControl:true,fullscreenControl:true});
    mref.current=m;setMap(m);
  }).catch(e=>alive&&setError(e.message));return()=>{alive=false;if(mref.current&&window.google)window.google.maps.event.clearInstanceListeners(mref.current);mref.current=null}},[]);
  useEffect(()=>{if(!map||!onClick)return;const l=map.addListener('click',e=>onClick({lat:e.latLng.lat(),lng:e.latLng.lng()}));return()=>l.remove()},[map,onClick]);
  useEffect(()=>{
    if(!map)return;const g=window.google.maps,overlays=[];
    const draw=(raw,name,color)=>{
      if(!raw)return;
      const points=Array.isArray(raw)?raw:raw.tipo==='poligono'?raw.pontos:null;
      if(points?.length>=2&&points.every(validPoint))overlays.push(new g.Polygon({map,paths:points.map(mapPoint),strokeColor:color,fillColor:color,fillOpacity:.15,strokeWeight:2}));
      else if(validPoint(raw)&&Number(raw.raio)>0)overlays.push(new g.Circle({map,center:mapPoint(raw),radius:Number(raw.raio),fillColor:color,fillOpacity:.15,strokeColor:color,strokeWeight:2}));
      const center=points?.[0]||raw;if(validPoint(center)&&name)overlays.push(new g.Marker({map,position:mapPoint(center),title:name,zIndex:9,icon:storeMarkerIcon(g)}));
    };
    establishments.forEach(e=>draw(e.cerca,e.nome,'#B38A00'));
    if(draft)draw(draft,'','#2373C8');
    if(storePin&&validPoint(storePin.position)){const pin=new g.Marker({map,position:mapPoint(storePin.position),title:'Arraste para reposicionar o ícone da loja',zIndex:11,draggable:true,icon:storeMarkerIcon(g)});pin.addListener('dragend',e=>storePin.onMove({lat:e.latLng.lat(),lng:e.latLng.lng()}));overlays.push(pin);}
    presence.filter(validPoint).forEach(p=>{overlays.push(new g.Circle({map,center:mapPoint(p),radius:80,fillColor:'#2373C8',fillOpacity:.14,strokeColor:'#2373C8',strokeOpacity:.35,strokeWeight:1}));overlays.push(new g.Marker({map,position:mapPoint(p),title:p.nome?('Motoboy '+p.nome+(p.proprio?' (próprio da loja)':'')):'Motoboy',zIndex:10,icon:courierMarkerIcon(g,p.heading)}));});
    if(!onClick&&!fitted.current){const pts=[...establishments.map(e=>Array.isArray(e.cerca)?e.cerca[0]:e.cerca?.pontos?.[0]||e.cerca),...presence].filter(validPoint);if(pts.length===1)map.panTo(mapPoint(pts[0]));else if(pts.length>1){const b=new g.LatLngBounds();pts.forEach(pt=>b.extend(mapPoint(pt)));map.fitBounds(b,64);}if(pts.length)fitted.current=true;}
    return()=>overlays.forEach(x=>x.setMap(null));
  },[map,establishments,presence,draft,storePin?.position?.lat,storePin?.position?.lng]);
  return <>{error?<div className="empty" style={{minHeight:120}}>{error}</div>:<div ref={el} className="map" style={{height}} aria-label="Mapa operacional"/>}</>;
}
export function FenceEditor({value,onChange}){
  const [mode,setMode]=useState(value?.tipo==='poligono'||Array.isArray(value)?'poligono':'circulo'),[radius,setRadius]=useState(value?.raio||300);
  const points=Array.isArray(value)?value:value?.pontos||[];
  const center=mode==='circulo'?(validPoint(value)?{lat:Number(value.lat),lng:Number(value.lng)}:null):points.length?{lat:points.reduce((n,p)=>n+Number(p.lat),0)/points.length,lng:points.reduce((n,p)=>n+Number(p.lng),0)/points.length}:null;
  const movePin=point=>{if(mode==='circulo')onChange({tipo:'circulo',...point,raio:Number(radius)});else if(center)onChange({tipo:'poligono',pontos:points.map(p=>({lat:Number(p.lat)+point.lat-center.lat,lng:Number(p.lng)+point.lng-center.lng}))})};
  return <div className="fence-editor">
    <div className="toolbar"><Field label="Formato"><select value={mode} onChange={e=>{setMode(e.target.value);onChange(null)}}><option value="circulo">Círculo</option><option value="poligono">Polígono</option></select></Field>
      {mode==='circulo'&&<Field label="Raio (m)"><input type="number" min="20" max="20000" value={radius} onChange={e=>{setRadius(e.target.value);if(value?.lat!=null)onChange({...value,raio:Number(e.target.value)})}}/></Field>}
      <Button type="button" secondary onClick={()=>onChange(null)}>Limpar cerca</Button>
    </div>
    <small>{mode==='circulo'?'Clique no mapa ou arraste o ícone da loja para reposicionar.':'Clique em pelo menos três pontos; arraste o ícone da loja para mover a área inteira.'} {value?mode==='poligono'?points.length+' ponto(s)':'Cerca definida.':'Opcional.'}</small>
    <MapPanel height={290} draft={value} storePin={center?{position:center,onMove:movePin}:null} onClick={point=>onChange(mode==='circulo'?{tipo:'circulo',...point,raio:Number(radius)}:{tipo:'poligono',pontos:[...points,point]})}/>
  </div>;
}

export function AddressInput({value,onChange,onSelect,...props}){
  const host=useRef(null),elRef=useRef(null),cb=useRef({onChange,onSelect});cb.current={onChange,onSelect};
  const [hint,setHint]=useState(''),[fallback,setFallback]=useState(false);
  useEffect(()=>onAuthFailure(()=>{setFallback(true);setHint('Google Maps recusou a chave (autenticação) — digite o endereço completo; confira sites liberados e a Places API (New) na chave.');}),[]);
  useEffect(()=>{let alive=true,el=null,onInput,onSelectEv;
    loadMaps().then(async g=>{
      if(!alive||!host.current||authFailed)return;
      const {PlaceAutocompleteElement}=await g.importLibrary('places');
      if(!alive||!host.current||!PlaceAutocompleteElement){if(alive){setFallback(true);setHint('Autocomplete indisponível (Places não habilitado) — digite o endereço completo.');}return;}
      el=new PlaceAutocompleteElement({includedRegionCodes:['br'],locationBias:new g.LatLngBounds({lat:-22.30,lng:-48.20},{lat:-21.75,lng:-47.55})});
      elRef.current=el;
      if(props.placeholder)el.placeholder=props.placeholder;
      el.value=value||'';
      el.style.width='100%';
      onInput=()=>cb.current.onChange(el.value||'');
      onSelectEv=async e=>{try{const place=e.placePrediction.toPlace();await place.fetchFields({fields:['formattedAddress','location','displayName','addressComponents']});
        if(place.location){const endereco=place.formattedAddress||place.displayName||el.value;el.value=endereco;cb.current.onChange(endereco);const comp=place.addressComponents||[],get=t=>comp.find(c=>c.types?.includes(t));const cidade=get('locality')?.longText||get('administrative_area_level_2')?.longText||'',uf=get('administrative_area_level_1')?.shortText||'',bairro=get('sublocality')?.longText||get('sublocality_level_1')?.longText||get('neighborhood')?.longText||'',cep=get('postal_code')?.longText||'',rua=get('route')?.longText||'',numero=get('street_number')?.longText||'';cb.current.onSelect?.({endereco,lat:place.location.lat(),lng:place.location.lng(),cidade,uf,bairro,cep,rua,numero,cidadeUf:[cidade,uf].filter(Boolean).join('/')});}
      }catch{setHint('Não consegui ler o endereço selecionado — confira e digite o número.');}};
      el.addEventListener('input',onInput);el.addEventListener('gmp-select',onSelectEv);
      host.current.replaceChildren(el);
    }).catch(()=>{if(alive){setFallback(true);setHint('Autocomplete indisponível — digite o endereço completo.');}});
    return()=>{alive=false;if(el){el.removeEventListener('input',onInput);el.removeEventListener('gmp-select',onSelectEv);el.remove();}elRef.current=null;};
  },[]);
  useEffect(()=>{const el=elRef.current;if(el&&document.activeElement!==el&&el.value!==(value||''))el.value=value||'';},[value]);
  if(fallback)return <><input value={value} onChange={e=>onChange(e.target.value)} autoComplete="off" {...props}/>{hint&&<small className="muted">{hint}</small>}</>;
  return <><div ref={host}/>{hint&&<small className="muted">{hint}</small>}</>;
}
const haversine=(a,b)=>{const R=6371000,d=x=>x*Math.PI/180,dLat=d(b.lat-a.lat),dLng=d(b.lng-a.lng),h=Math.sin(dLat/2)**2+Math.cos(d(a.lat))*Math.cos(d(b.lat))*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.sqrt(h))};
export function RouteMap({origin,originAddress,stops=[],onRoute,height=360}){
  const el=useRef(null),[error,setError]=useState(''),[note,setNote]=useState('');
  const key=JSON.stringify([origin,originAddress,stops]);
  useEffect(()=>onAuthFailure(()=>setError('Google Maps recusou a chave (autenticação). Confira sites liberados e APIs na chave.')),[]);
  useEffect(()=>{let alive=true,timer=setTimeout(()=>{
    loadMaps().then(async g=>{
      if(!alive||!el.current)return;
      let org=validPoint(origin)?mapPoint(origin):null;
      if(!org&&originAddress&&g.Geocoder){try{const r=await new g.Geocoder().geocode({address:originAddress,region:'BR'});const loc=r.results?.[0]?.geometry?.location;if(loc)org={lat:loc.lat(),lng:loc.lng()};}catch{}}
      const pts=stops.filter(validPoint).map(mapPoint);
      const map=new g.Map(el.current,{center:org||pts[0]||{lat:-22.0175,lng:-47.8908},zoom:13,streetViewControl:false,mapTypeControl:false,gestureHandling:'greedy'});
      if(org)new g.Marker({map,position:org,title:'Coleta (loja)',label:'L'});
      pts.forEach((pt,i)=>new g.Marker({map,position:pt,title:'Parada '+(i+1),label:String(i+1)}));
      if(!org||!pts.length){setNote(org?'Selecione um endereço na lista para ver a rota.':'Endereço da loja sem localização no mapa.');onRoute?.(null);return;}
      const bounds=new g.LatLngBounds();[org,...pts].forEach(pt=>bounds.extend(pt));map.fitBounds(bounds,60);
      const fallback=()=>{if(!alive)return;new g.Polyline({map,path:[org,...pts],strokeColor:'#2373C8',strokeWeight:4});let m=0,prev=org;pts.forEach(pt=>{m+=haversine(prev,pt);prev=pt});setNote('Rota aproximada em linha reta (Directions indisponível).');onRoute?.(m);};
      if(!g.DirectionsService){fallback();return;}
      new g.DirectionsService().route({origin:org,destination:pts[pts.length-1],waypoints:pts.slice(0,-1).map(location=>({location,stopover:true})),travelMode:g.TravelMode.DRIVING,region:'BR'},(res,status)=>{
        if(!alive)return;
        if(status==='OK'&&res?.routes?.[0]){new g.DirectionsRenderer({map,suppressMarkers:true,polylineOptions:{strokeColor:'#2373C8',strokeWeight:5}}).setDirections(res);const m=res.routes[0].legs.reduce((n,l)=>n+(l.distance?.value||0),0);setNote('');onRoute?.(m);}
        else fallback();
      });
    }).catch(e=>alive&&setError(e.message+' Digite o endereço completo; a cotação continua normal.'));
  },350);return()=>{alive=false;clearTimeout(timer)}},[key]);
  return <div>{error?<div className="empty" style={{minHeight:100}}>{error}</div>:<div ref={el} className="map" style={{height}} aria-label="Mapa da rota"/>}{note&&<small className="muted">{note}</small>}</div>;
}

export async function optimizeStops(origin,originAddress,stops){
  const g=await loadMaps();
  let org=validPoint(origin)?mapPoint(origin):null;
  if(!org&&originAddress&&g.Geocoder){try{const r=await new g.Geocoder().geocode({address:originAddress,region:'BR'});const loc=r.results?.[0]?.geometry?.location;if(loc)org={lat:loc.lat(),lng:loc.lng()};}catch{}}
  const pts=stops.map((st,i)=>({i,pt:validPoint(st)?mapPoint(st):null})).filter(x=>x.pt);
  if(!org||pts.length<2)return null;
  if(g.DirectionsService&&pts.length<=25){
    const order=await new Promise(resolve=>{
      new g.DirectionsService().route({origin:org,destination:pts.reduce((a,b)=>haversine(org,b.pt)>haversine(org,a.pt)?b:a).pt,waypoints:pts.filter(x=>x!==pts.reduce((a,b)=>haversine(org,b.pt)>haversine(org,a.pt)?b:a)).map(x=>({location:x.pt,stopover:true})),optimizeWaypoints:true,travelMode:g.TravelMode.DRIVING,region:'BR'},(res,status)=>{
        if(status==='OK'&&res?.routes?.[0]?.waypoint_order){const wo=res.routes[0].waypoint_order;const dest=pts.reduce((a,b)=>haversine(org,b.pt)>haversine(org,a.pt)?b:a),wp=pts.filter(x=>x!==dest);resolve([...wo.map(k=>wp[k].i),dest.i]);}
        else resolve(null);
      });
    });
    if(order)return order;
  }
  const remaining=[...pts],order=[];let prev=org;
  while(remaining.length){let best=0,bd=Infinity;remaining.forEach((x,k)=>{const d=haversine(prev,x.pt);if(d<bd){bd=d;best=k;}});const [x]=remaining.splice(best,1);order.push(x.i);prev=x.pt;}
  return order;
}

// Mapa do motoboy (PWA): híbrido, centrado nele sem entrega; com entrega
// aceita, trajeto coleta (loja) -> destinos com marcadores e linha da rota.
// O Directions é chamado uma vez por entrega/endereços (cache de módulo
// entre abas e etapas); o GPS só move o marcador dele, sem recalcular rota.
const courierRouteCache=new Map();
export function CourierMap({position,route,stageLabel,height=320}){
  const el=useRef(null),mapRef=useRef(null),selfRef=useRef(null),haloRef=useRef(null),routeOverlays=useRef([]);
  const [ready,setReady]=useState(false),[error,setError]=useState(''),[note,setNote]=useState(''),[follow,setFollow]=useState(true),[summary,setSummary]=useState('');
  const followRef=useRef(true);followRef.current=follow;
  const routeKey=route?.key||'';
  useEffect(()=>onAuthFailure(()=>setError('Google Maps recusou a chave (autenticação). Confira sites liberados e APIs na chave.')),[]);
  useEffect(()=>{let alive=true;loadMaps().then(g=>{
    if(!alive||!el.current)return;
    const center=validPoint(position)?mapPoint(position):{lat:-22.0175,lng:-47.8908};
    const map=new g.Map(el.current,{center,zoom:validPoint(position)?15:13,mapTypeId:'hybrid',streetViewControl:false,mapTypeControl:false,fullscreenControl:true,gestureHandling:'greedy'});
    mapRef.current=map;
    map.addListener('dragstart',()=>setFollow(false));
    setReady(true);
  }).catch(e=>alive&&setError(e.message));return()=>{alive=false;routeOverlays.current.forEach(x=>x.setMap(null));routeOverlays.current=[];if(selfRef.current)selfRef.current.setMap(null);selfRef.current=null;if(haloRef.current)haloRef.current.setMap(null);haloRef.current=null;if(mapRef.current&&window.google)window.google.maps.event.clearInstanceListeners(mapRef.current);mapRef.current=null}},[]);
  // Marcador dele + centralização: só posição, nenhum custo de rota.
  useEffect(()=>{
    if(!ready||!mapRef.current||!validPoint(position))return;
    const g=window.google.maps,pt=mapPoint(position);
    const haloRadius=Math.min(150,Math.max(15,Number(position.accuracy)||0));
    if(haloRadius>15){
      if(!haloRef.current)haloRef.current=new g.Circle({map:mapRef.current,center:pt,radius:haloRadius,fillColor:'#2373C8',fillOpacity:.14,strokeColor:'#2373C8',strokeOpacity:.35,strokeWeight:1,zIndex:1});
      else{haloRef.current.setCenter(pt);haloRef.current.setRadius(haloRadius);}
    }else if(haloRef.current){haloRef.current.setMap(null);haloRef.current=null;}
    if(!selfRef.current){
      selfRef.current=new g.Marker({map:mapRef.current,position:pt,title:'Você (motoboy)',zIndex:10,icon:courierMarkerIcon(g,position.heading)});
      if(!routeKey){mapRef.current.setZoom(15);mapRef.current.panTo(pt);}
    }else{selfRef.current.setPosition(pt);selfRef.current.setIcon(courierMarkerIcon(g,position.heading));}
    if(followRef.current&&!routeKey)mapRef.current.panTo(pt);
  },[ready,position?.lat,position?.lng,position?.heading,position?.accuracy,routeKey]);
  // Rota: depende só da entrega/endereços (routeKey), nunca do GPS.
  useEffect(()=>{
    if(!ready||!mapRef.current)return;
    let alive=true;
    routeOverlays.current.forEach(x=>x.setMap(null));routeOverlays.current=[];
    setSummary('');setNote('');
    if(!route)return;
    const g=window.google.maps,map=mapRef.current;
    const drawMarkers=points=>{
      const labels=['L',...route.destinos.map((_,i)=>String(i+1))];
      const titles=['Coleta (loja)',...route.destinos.map((_,i)=>'Destino '+(i+1))];
      points.forEach((pt,i)=>{if(pt)routeOverlays.current.push(new g.Marker({map,position:pt,title:titles[i],label:labels[i]}));});
      const bounds=new g.LatLngBounds();points.filter(Boolean).forEach(pt=>bounds.extend(pt));
      if(validPoint(position))bounds.extend(mapPoint(position));
      if(!bounds.isEmpty())map.fitBounds(bounds,56);
    };
    const drawDirections=res=>{
      const renderer=new g.DirectionsRenderer({map,suppressMarkers:true,polylineOptions:{strokeColor:'#F5C400',strokeWeight:6,strokeOpacity:.95}});
      renderer.setDirections(res);routeOverlays.current.push(renderer);
      const legs=res.routes[0].legs;
      drawMarkers([legs[0].start_location,...legs.map(l=>l.end_location)]);
      const meters=legs.reduce((n,l)=>n+(l.distance?.value||0),0),seconds=legs.reduce((n,l)=>n+(l.duration?.value||0),0);
      if(meters)setSummary('Rota loja → cliente: '+(meters/1000).toFixed(1).replace('.',',')+' km'+(seconds?' · ~'+Math.max(1,Math.round(seconds/60))+' min':''));
    };
    const fallback=async()=>{
      if(!g.Geocoder){if(alive)setNote('Rota indisponível no mapa agora. Use os botões de navegação abaixo.');return;}
      const geocoder=new g.Geocoder(),points=[];
      const alvos=[route.origin,...(route.waypoints||[]),route.destination];
      for(const address of alvos){
        if(address&&typeof address==='object'){points.push({lat:Number(address.lat),lng:Number(address.lng)});continue}
        try{const r=await geocoder.geocode({address,region:'BR'});const loc=r.results?.[0]?.geometry?.location;points.push(loc?{lat:loc.lat(),lng:loc.lng()}:null);}catch{points.push(null);}
      }
      if(!alive)return;
      const pts=points.filter(Boolean);
      if(pts.length>=2)routeOverlays.current.push(new g.Polyline({map,path:pts,strokeColor:'#F5C400',strokeWeight:5,strokeOpacity:.95}));
      drawMarkers(points);
      setNote('Rota aproximada em linha reta (Directions indisponível). Os botões de navegação continuam valendo.');
    };
    const cached=courierRouteCache.get(routeKey);
    if(cached){drawDirections(cached);return()=>{alive=false};}
    if(!g.DirectionsService){fallback();return()=>{alive=false};}
    new g.DirectionsService().route({origin:route.origin,destination:route.destination,waypoints:route.waypoints.map(location=>({location,stopover:true})),travelMode:g.TravelMode.DRIVING,region:'BR'},(res,status)=>{
      if(!alive)return;
      if(status==='OK'&&res?.routes?.[0]){
        if(courierRouteCache.size>20)courierRouteCache.clear();
        courierRouteCache.set(routeKey,res);drawDirections(res);
      }else fallback();
    });
    return()=>{alive=false};
  },[ready,routeKey]);
  if(error)return <div className="empty" style={{minHeight:120}}>{error} Os endereços e botões de navegação continuam disponíveis.</div>;
  return <div className="moto-map-wrap">
    <div ref={el} className="map moto-map" style={{height}} aria-label="Mapa com sua localização e a rota da entrega"/>
    <div className="moto-map-legend">
      <span><i className="dot self" aria-hidden="true">🏍</i>Você</span>
      {route&&<><span><i className="dot store"/>Coleta (loja)</span><span><i className="dot dest"/>Destino</span></>}
      <button type="button" className="small-link" onClick={()=>{setFollow(true);if(mapRef.current&&validPoint(position)){mapRef.current.setZoom(Math.max(mapRef.current.getZoom()||15,15));mapRef.current.panTo(mapPoint(position));}}}>Centralizar em mim</button>
    </div>
    {stageLabel&&<p className="moto-map-stage">{stageLabel}</p>}
    {summary&&<p className="muted">{summary}</p>}
    {note&&<small className="muted">{note}</small>}
  </div>;
}
