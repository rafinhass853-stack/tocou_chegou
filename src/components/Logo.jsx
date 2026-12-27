import React from 'react';
// Logo Tocou, Chegou: sino de chegada (tocou!) com ondas de som e ponto de destino.
export function LogoMark({size=42}){
  return <svg className="logo-mark" width={size} height={size} viewBox="0 0 96 96" role="img" aria-label="Tocou, Chegou">
    <defs><linearGradient id="tcg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FF7A18"/><stop offset=".55" stopColor="#FF4D2E"/><stop offset="1" stopColor="#E8321E"/></linearGradient></defs>
    <rect width="96" height="96" rx="26" fill="url(#tcg)"/>
    <path d="M14 34a22 22 0 0 1 7-15M82 34a22 22 0 0 0-7-15" fill="none" stroke="#FFD23F" strokeWidth="6" strokeLinecap="round"/>
    <path d="M48 24a17 17 0 0 1 17 17c0 12 4 16 7 19H24c3-3 7-7 7-19a17 17 0 0 1 17-17Z" fill="#fff"/>
    <circle cx="48" cy="70" r="7" fill="#FFD23F"/>
    <circle cx="48" cy="17" r="4.5" fill="#fff"/>
  </svg>;
}
export function Logo({size=42,sub}){
  return <span className="logo"><LogoMark size={size}/><span className="logo-word">Tocou, <em>Chegou</em>{sub&&<small>{sub}</small>}</span></span>;
}
