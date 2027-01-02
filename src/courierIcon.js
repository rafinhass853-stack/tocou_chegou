// Ícone do motoboy no mapa: moto desenhada em SVG dentro de um selo
// azul-marinho com anel branco (legível no híbrido/satélite). Com heading
// do GPS, uma setinha âmbar gira na borda indicando a direção; a moto
// fica sempre em pé. Sem heading, sem seta.
export function courierIconSvg(heading){
  const h=heading==null?NaN:Number(heading);
  const arrow=Number.isFinite(h)
    ? `<g transform="rotate(${((h%360)+360)%360} 24 24)"><path d="M24 1.5 L28.5 9 L19.5 9 Z" fill="#F5C400" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round"/></g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">`
    + arrow
    + `<circle cx="24" cy="24" r="19" fill="#10233F" stroke="#FFFFFF" stroke-width="3"/>`
    + `<circle cx="24" cy="24" r="19" fill="none" stroke="#F5C400" stroke-width="1.4" stroke-opacity=".55"/>`
    + `<g fill="none" stroke="#FFB020" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">`
    + `<circle cx="15.5" cy="32.5" r="4.6" fill="#10233F"/>`
    + `<circle cx="33.5" cy="32.5" r="4.6" fill="#10233F"/>`
    + `<path d="M15.5 32.5 L20.5 23 H26.5 L33.5 32.5"/>`
    + `<path d="M20.5 23 L17.5 17.5 H13.5"/>`
    + `<path d="M26.5 23 L29.5 16.5 H33.5"/>`
    + `<path d="M17 20.5 H24"/>`
    + `</g>`
    + `<circle cx="23.5" cy="13" r="3.1" fill="#FFFFFF"/>`
    + `<path d="M23.5 16.5 L21.5 22" stroke="#FFFFFF" stroke-width="2.7" stroke-linecap="round"/>`
    + `</svg>`;
}
export function courierMarkerIcon(g,heading,size=44){
  return {
    url:'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(courierIconSvg(heading)),
    scaledSize:new g.Size(size,size),
    anchor:new g.Point(size/2,size/2),
  };
}
