// Login do entregador: telefone + senha (mesma credencial do PWA).
// O telefone canônico vira o e-mail interno derivado (hash) que o servidor
// grava no Firebase Auth; o entregador nunca digita e-mail interno.
import * as Crypto from 'expo-crypto';
export function normalizePhoneBR(value){
  const raw=String(value??'').trim();
  if(!/^[\d+() .-]+$/.test(raw))return null;
  let n=raw.replace(/\D/g,'');
  if(n.startsWith('0055'))n=n.slice(2);
  if((n.length===11||n.length===12)&&n.startsWith('0'))n=n.slice(1);
  if(n.length===10||n.length===11)n='55'+n;
  return /^55[1-9]\d[2-9]\d{7,8}$/.test(n)?n:null;
}
export async function courierLoginIdentifier(value){
  const phone=normalizePhoneBR(value);
  if(!phone)throw Error('Informe seu telefone com DDD, ex.: (16) 99999-9999.');
  const hex=await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,'motoboy:'+phone);
  return 'motoboy.'+hex.slice(0,48)+'@telefone.tocouchegou.invalid';
}
