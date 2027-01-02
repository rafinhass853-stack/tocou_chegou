// Ícone do estabelecimento no mapa operacional: fachada de loja com toldo
// coral/âmbar e sino de chegada, em selo claro com anel azul-marinho —
// par visual do ícone do motoboy, legível no híbrido/satélite e bem
// diferente do pino vermelho padrão.
const NAVY='#16305E';
const CORAL='#E4572E';
export function storeIconSvg(){
  return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">`
    + `<circle cx="24" cy="24" r="19" fill="#FFFFFF" stroke="${NAVY}" stroke-width="2.6"/>`
    + `<circle cx="24" cy="24" r="16.6" fill="none" stroke="#F5C400" stroke-width="1.1" stroke-opacity=".65"/>`
    // Sino de chegada sobre a fachada
    + `<path d="M24 8.6 a3.4 3.4 0 0 1 3.4 3.4 c0 1.7.7 2.6 1.5 3.4 H19.1 c.8-.8 1.5-1.7 1.5-3.4 A3.4 3.4 0 0 1 24 8.6 Z" fill="#F5C400" stroke="${NAVY}" stroke-width="1.1" stroke-linejoin="round"/>`
    + `<circle cx="24" cy="17.4" r="1.3" fill="${NAVY}"/>`
    // Toldo listrado coral/branco
    + `<path d="M13 21.5 L15.2 17.8 h17.6 L35 21.5 a3.1 3.1 0 0 1-6.2 0 a3.1 3.1 0 0 1-6.2 0 a3.1 3.1 0 0 1-6.2 0 a3.1 3.1 0 0 1-3.4-.6 Z" fill="${CORAL}"/>`
    + `<path d="M19.4 17.8 h3.2 l.6 3.7 a3.1 3.1 0 0 1-4.4-.2 Z" fill="#FFFFFF" fill-opacity=".92"/>`
    + `<path d="M25.4 17.8 h3.2 l.6 3.7 a3.1 3.1 0 0 1-4.4-.2 Z" fill="#FFFFFF" fill-opacity=".92"/>`
    // Fachada: paredes navy, porta e vitrine claras
    + `<path d="M15 24.6 h18 v11.2 a1.6 1.6 0 0 1-1.6 1.6 H16.6 A1.6 1.6 0 0 1 15 35.8 Z" fill="${NAVY}"/>`
    + `<rect x="17.2" y="27" width="5.4" height="5.2" rx=".9" fill="#BFE6F7"/>`
    + `<path d="M26.2 37.4 v-8 a1.4 1.4 0 0 1 1.4-1.4 h2.2 a1.4 1.4 0 0 1 1.4 1.4 v8 Z" fill="#F5C400"/>`
    + `<circle cx="30" cy="33" r=".8" fill="${NAVY}"/>`
    + `</svg>`;
}
export function storeMarkerIcon(g,size=48){
  return {
    url:'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(storeIconSvg()),
    scaledSize:new g.Size(size,size),
    anchor:new g.Point(size/2,size/2),
  };
}
