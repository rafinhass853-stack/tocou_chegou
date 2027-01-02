export const documentDigits=value=>String(value??'').replace(/\D/g,'');
export function maskDocument(value,max=14){
  const n=documentDigits(value).slice(0,max);
  if(n.length<=11)return n.replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/,'$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/,'.$1-$2');
  return n.replace(/^(\d{2})(\d)/,'$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/,'$1.$2.$3').replace(/\.(\d{3})(\d)/,'.$1/$2').replace(/\/(\d{4})(\d)/,'/$1-$2');
}
// CPF/CNPJ com dígitos verificadores (mesma regra do servidor em domain.cjs).
export function validDocument(value){
  const n=documentDigits(value);
  if(!/^(\d{11}|\d{14})$/.test(n)||/^([0-9])\1+$/.test(n))return false;
  const calc=(s,weights)=>{const rest=s.split('').reduce((a,d,i)=>a+Number(d)*weights[i],0)%11;return rest<2?0:11-rest};
  if(n.length===11)return calc(n.slice(0,9),[10,9,8,7,6,5,4,3,2])===Number(n[9])&&calc(n.slice(0,10),[11,10,9,8,7,6,5,4,3,2])===Number(n[10]);
  return calc(n.slice(0,12),[5,4,3,2,9,8,7,6,5,4,3,2])===Number(n[12])&&calc(n.slice(0,13),[6,5,4,3,2,9,8,7,6,5,4,3,2])===Number(n[13]);
}
// CPF parcialmente mascarado para listas onde o documento completo não é
// necessário (ex.: motoboy próprio na tela da loja): ***.***.777-35.
export function maskDocumentPartial(value){
  const n=documentDigits(value);
  if(n.length===11)return '***.***.'+n.slice(6,9)+'-'+n.slice(9);
  if(n.length===14)return '**.***.***/****-'+n.slice(12);
  return n?'***':'';
}
// Telefone BR canônico (55+DDD+número), mesma regra do servidor: aceita
// máscara, +55, 0055 e zero de tronco; null se inválido.
export function normalizePhoneBR(value){
  if(typeof value!=='string'&&typeof value!=='number')return null;
  const raw=String(value).trim();
  if(!/^[\d+() .-]+$/.test(raw))return null;
  let n=documentDigits(raw);
  if(n.startsWith('0055'))n=n.slice(2);
  if((n.length===11||n.length===12)&&n.startsWith('0'))n=n.slice(1);
  if(n.length===10||n.length===11)n='55'+n;
  return /^55[1-9]\d[2-9]\d{7,8}$/.test(n)?n:null;
}
// Máscara de exibição/edição: (16) 99999-9999 ou (16) 3333-4444. Aceita o
// valor canônico gravado (com 55) e o que a pessoa está digitando.
export function maskPhone(value){
  let n=documentDigits(value);
  if(n.startsWith('0055'))n=n.slice(4);
  else if(n.length>11&&n.startsWith('55'))n=n.slice(2);
  else if(n.length===12&&n.startsWith('0'))n=n.slice(1);
  n=n.slice(0,11);
  if(n.length<=2)return n?'('+n:'';
  const ddd=n.slice(0,2),rest=n.slice(2);
  if(rest.length<=4)return '('+ddd+') '+rest;
  const cut=rest.length>8?5:4;
  return '('+ddd+') '+rest.slice(0,cut)+'-'+rest.slice(cut);
}
// Placa Mercosul (ABC1D23) e antiga (ABC1234): gravada sem hífen, exibida
// ABC-1D23 em todas as telas.
export const normalizePlate=value=>String(value??'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,7);
export const validPlate=value=>/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(normalizePlate(value));
export function maskPlate(value){
  const n=normalizePlate(value);
  return n.length>3?n.slice(0,3)+'-'+n.slice(3):n;
}
async function sha256Hex(text){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
export async function loginIdentifier(value){
  const identity=value.trim().toLowerCase();
  if(identity.includes('@')){
    if(identity.endsWith('@documento.tocouchegou.invalid')||identity.endsWith('@telefone.tocouchegou.invalid'))throw Error('Informe o CPF/CNPJ ou o e-mail cadastrado.');
    return identity;
  }
  const n=documentDigits(identity);
  if(!/^[\d.\/\-\s]+$/.test(identity)||![11,14].includes(n.length))throw Error('Informe um CPF ou CNPJ completo, ou o e-mail de acesso.');
  const hex=await sha256Hex(n);
  return 'loja.'+hex.slice(0,48)+'@documento.tocouchegou.invalid';
}
// Login do motoboy: só telefone + senha. O telefone vira o mesmo e-mail
// interno derivado que o servidor grava no Firebase Auth (hash do número
// canônico); e-mail de contato não é credencial.
export async function courierLoginIdentifier(value){
  const phone=normalizePhoneBR(value);
  if(!phone)throw Error('Informe seu telefone com DDD, ex.: (16) 99999-9999.');
  const hex=await sha256Hex('motoboy:'+phone);
  return 'motoboy.'+hex.slice(0,48)+'@telefone.tocouchegou.invalid';
}
// Login do cliente: celular ou CPF + senha (mesma regra do servidor). A
// credencial é derivada do celular; CPF é alias resolvido pelo servidor.
export async function customerLoginIdentifier(value){
  const phone=normalizePhoneBR(value);
  if(!phone)throw Error('Informe seu celular com DDD, ex.: (16) 99999-9999.');
  const hex=await sha256Hex('cliente:'+phone);
  return 'cliente.'+hex.slice(0,48)+'@telefone.tocouchegou.invalid';
}
export function parseCustomerIdentifier(value){
  const raw=String(value??'').trim();
  if(!raw||!/^[\d+() .-]+$/.test(raw))return null;
  const n=documentDigits(raw);
  const cpfFormatado=/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(raw);
  const cpf=n.length===11&&validDocument(n)?n:null;
  const celular=cpfFormatado?null:normalizePhoneBR(raw);
  if(cpfFormatado)return cpf?{tipo:'cpf',cpf,celular:null,ambiguo:false}:null;
  if(celular&&cpf&&n.length===11)return {tipo:'ambiguo',cpf,celular,ambiguo:true};
  if(celular)return {tipo:'celular',cpf:null,celular,ambiguo:false};
  if(cpf)return {tipo:'cpf',cpf,celular:null,ambiguo:false};
  return null;
}
// Máscara do campo único: com ponto vira CPF, com parêntese/+55 vira celular;
// dígitos puros ficam como digitados até dar para decidir.
export function maskCustomerIdentifier(value){
  const raw=String(value??'');
  if(raw.includes('.'))return maskDocument(raw,11);
  if(raw.includes('(')||raw.trim().startsWith('+'))return maskPhone(raw);
  return raw.replace(/[^\d -]/g,'').slice(0,14);
}

// Login do garçom: telefone + senha, credencial derivada própria (não
// mistura com motoboy/cliente mesmo se o telefone for o mesmo).
export async function waiterLoginIdentifier(value){
  const phone=normalizePhoneBR(value);
  if(!phone)throw Error('Informe seu telefone com DDD, ex.: (16) 99999-9999.');
  const hex=await sha256Hex('garcom:'+phone);
  return 'garcom.'+hex.slice(0,48)+'@telefone.tocouchegou.invalid';
}
