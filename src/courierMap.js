// Rota do motoboy (PWA): coleta na loja -> destinos do cliente, a partir dos
// endereços que a visão dele já recebe após aceitar. A chave da rota depende
// só da entrega e dos endereços — nunca da posição GPS — para o Directions
// ser chamado uma vez por entrega (cache entre abas/etapas), sem custo a
// cada atualização de localização.
export function courierRoute(current){
  const coleta=String(current?.coleta||'').trim();
  const destinos=(current?.destinos||[]).map(x=>String(x||'').trim()).filter(Boolean);
  if(!current?.id||!coleta||!destinos.length)return null;
  // Destino com coordenadas salvas (Places) manda no trajeto; texto é reserva.
  const pontos=destinos.map((texto,i)=>{const d=current.detalhesDestinos?.[i];return d?.lat!=null&&d?.lng!=null&&Number.isFinite(Number(d.lat))&&Number.isFinite(Number(d.lng))?{lat:Number(d.lat),lng:Number(d.lng)}:texto});
  return {
    key:[current.id,coleta,...destinos].join('|'),
    origin:coleta,
    destination:pontos[pontos.length-1],
    waypoints:pontos.slice(0,-1),
    destinos,
  };
}
export function courierStageLabel(status){
  if(status==='aceita')return 'Vá até a coleta na loja.';
  if(status==='coletada')return 'Coleta feita: inicie o transporte para o destino.';
  if(status==='em_transporte')return 'Siga para o destino do cliente.';
  return '';
}
export const validPosition=p=>p?.lat!=null&&p?.lng!=null&&Number.isFinite(Number(p.lat))&&Number.isFinite(Number(p.lng))&&Math.abs(Number(p.lat))<=90&&Math.abs(Number(p.lng))<=180;
