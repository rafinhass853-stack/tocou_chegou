// Ícone do motoboy no mapa: silhueta azul-marinho de motoboy de capacete
// em scooter com baú de entrega atrás e três linhas ciano de velocidade,
// dentro de um selo claro com anel azul-marinho (contraste no
// híbrido/satélite). Com heading do GPS, uma setinha âmbar gira na borda
// indicando a direção; a silhueta fica sempre em pé. Sem heading, sem seta.
const NAVY='#16305E';
const CYAN='#0FA8E0';
export function courierIconSvg(heading){
  const h=heading==null?NaN:Number(heading);
  const arrow=Number.isFinite(h)
    ? `<g transform="rotate(${((h%360)+360)%360} 24 24)"><path d="M24 1.5 L28.5 9 L19.5 9 Z" fill="#F5C400" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round"/></g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">`
    + arrow
    + `<circle cx="24" cy="24" r="19" fill="#FFFFFF" stroke="${NAVY}" stroke-width="2.6"/>`
    + `<circle cx="24" cy="24" r="16.6" fill="none" stroke="#F5C400" stroke-width="1.1" stroke-opacity=".65"/>`
    // Linhas de velocidade atrás do baú
    + `<g fill="${CYAN}">`
    + `<rect x="9.6" y="18.6" width="3.4" height="2.2" rx="1.1"/>`
    + `<rect x="8.8" y="22.4" width="4.2" height="2.2" rx="1.1"/>`
    + `<rect x="8" y="26.2" width="5" height="2.2" rx="1.1"/>`
    + `</g>`
    // Baú/caixa de entrega
    + `<path d="M14.6 15.2 h7.6 a1.4 1.4 0 0 1 1.4 1.4 v8 a1.4 1.4 0 0 1-1.4 1.4 h-7.6 a1.4 1.4 0 0 1-1.4-1.4 v-8 a1.4 1.4 0 0 1 1.4-1.4 Z" fill="${NAVY}"/>`
    + `<path d="M16.9 15.2 h2.9 l-.7 2.6 h-1.5 Z" fill="#FFFFFF"/>`
    // Scooter: corpo, assoalho e escudo dianteiro
    + `<path d="M13.8 28.4 q5.4-1.6 8.4.6 l1 3.4 h-7.4 q-2.4 0-2.6-2 Z" fill="${NAVY}"/>`
    + `<path d="M21 33.6 h11.4" stroke="${NAVY}" stroke-width="2.6" stroke-linecap="round"/>`
    + `<path d="M34.8 21.6 q3.4 3 4.2 7.6 q.3 2-1.8 2.2 l-2.6.2 q-1.8.1-2-1.7 l-.9-6.4 q-.2-1.9 3.1-1.9 Z" fill="${NAVY}"/>`
    // Rodas com cubo claro
    + `<circle cx="17" cy="34.6" r="4.4" fill="${NAVY}"/><circle cx="17" cy="34.6" r="1.8" fill="#FFFFFF"/>`
    + `<circle cx="36.4" cy="34.6" r="4.4" fill="${NAVY}"/><circle cx="36.4" cy="34.6" r="1.8" fill="#FFFFFF"/>`
    // Motoboy: perna, tronco, braço e capacete
    + `<g fill="none" stroke="${NAVY}" stroke-linecap="round" stroke-linejoin="round">`
    + `<path d="M26.4 25.6 L31 28.4 L30.6 33" stroke-width="3.6"/>`
    + `<path d="M28.6 17.6 L26.4 25.6" stroke-width="4.6"/>`
    + `<path d="M28.2 19.6 L33.6 22.4" stroke-width="3.2"/>`
    + `</g>`
    + `<path d="M25.2 13.4 a4.3 4.3 0 0 1 8.4-1 l1.9.8 q.6.3.1.8 l-2.5.5 a4.3 4.3 0 0 1-3.4 2.2 q-3.6.2-4.5-3.3 Z" fill="${NAVY}"/>`
    + `<circle cx="30.6" cy="14.6" r=".95" fill="#FFFFFF"/>`
    + `</svg>`;
}
export function courierMarkerIcon(g,heading,size=48){
  return {
    url:'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(courierIconSvg(heading)),
    scaledSize:new g.Size(size,size),
    anchor:new g.Point(size/2,size/2),
  };
}
