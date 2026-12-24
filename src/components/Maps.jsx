import React,{useEffect,useRef,useState} from 'react';
import {Button,Field} from './UI';
let loadPromise;
function loadMaps(){
  if(window.google?.maps?.Map)return Promise.resolve(window.google.maps);
  if(loadPromise)return loadPromise;
  const key=import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if(!key)return Promise.reject(new Error('Google Maps não configurado.'));
  loadPromise=new Promise((resolve,reject)=>{
    const s=document.createElement('script');s.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(key)+'&v=weekly&loading=async&callback=tcMapsReady';
    window.tcMapsReady=()=>{delete window.tcMapsReady;resolve(window.google.maps)};
    s.onerror=()=>{s.remove();delete window.tcMapsReady;loadPromise=null;reject(new Error('Falha ao carregar Google Maps.'))};
    document.head.appendChild(s);
  });
  return loadPromise;
}
const validPoint=p=>p?.lat!=null&&p?.lng!=null&&Number.isFinite(Number(p.lat))&&Number.isFinite(Number(p.lng));
const mapPoint=p=>({lat:Number(p.lat),lng:Number(p.lng)});
export function MapPanel({establishments=[],presence=[],draft,onClick,height=440}){
  const el=useRef(null),mref=useRef(null),[map,setMap]=useState(null),[error,setError]=useState('');
  useEffect(()=>{let alive=true;loadMaps().then(g=>{
    if(!alive||!el.current)return;
    const m=new g.Map(el.current,{center:{lat:-22.0175,lng:-47.8908},zoom:13,mapTypeId:'roadmap',streetViewControl:false,mapTypeControl:true,fullscreenControl:true});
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
      const center=points?.[0]||raw;if(validPoint(center)&&name)overlays.push(new g.Marker({map,position:mapPoint(center),title:name}));
    };
    establishments.forEach(e=>draw(e.cerca,e.nome,'#B38A00'));
    if(draft)draw(draft,'','#2373C8');
    presence.filter(validPoint).forEach(p=>overlays.push(new g.Circle({map,center:mapPoint(p),radius:100,fillColor:'#16A34A',fillOpacity:.6,strokeColor:'#166534',strokeWeight:2})));
    return()=>overlays.forEach(x=>x.setMap(null));
  },[map,establishments,presence,draft]);
  return <>{error?<div className="empty" style={{minHeight:120}}>{error}</div>:<div ref={el} className="map" style={{height}} aria-label="Mapa operacional"/>}</>;
}
export function FenceEditor({value,onChange}){
  const [mode,setMode]=useState(value?.tipo==='poligono'||Array.isArray(value)?'poligono':'circulo'),[radius,setRadius]=useState(value?.raio||300);
  const points=Array.isArray(value)?value:value?.pontos||[];
  return <div className="fence-editor">
    <div className="toolbar"><Field label="Formato"><select value={mode} onChange={e=>{setMode(e.target.value);onChange(null)}}><option value="circulo">Círculo</option><option value="poligono">Polígono</option></select></Field>
      {mode==='circulo'&&<Field label="Raio (m)"><input type="number" min="20" max="20000" value={radius} onChange={e=>{setRadius(e.target.value);if(value?.lat!=null)onChange({...value,raio:Number(e.target.value)})}}/></Field>}
      <Button type="button" secondary onClick={()=>onChange(null)}>Limpar cerca</Button>
    </div>
    <small>{mode==='circulo'?'Clique no centro da área.':'Clique em pelo menos três pontos para definir a área.'} {value?mode==='poligono'?points.length+' ponto(s)':'Cerca definida.':'Opcional.'}</small>
    <MapPanel height={290} draft={value} onClick={point=>onChange(mode==='circulo'?{tipo:'circulo',...point,raio:Number(radius)}:{tipo:'poligono',pontos:[...points,point]})}/>
  </div>;
}
