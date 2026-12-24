export const documentDigits=value=>String(value??'').replace(/\D/g,'');
export function maskDocument(value,max=14){
  const n=documentDigits(value).slice(0,max);
  if(n.length<=11)return n.replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/,'$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/,'.$1-$2');
  return n.replace(/^(\d{2})(\d)/,'$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/,'$1.$2.$3').replace(/\.(\d{3})(\d)/,'.$1/$2').replace(/\/(\d{4})(\d)/,'/$1-$2');
}
export async function loginIdentifier(value){
  const identity=value.trim().toLowerCase();
  if(identity.includes('@')){
    if(identity.endsWith('@documento.tocouchegou.invalid'))throw Error('Informe o CPF/CNPJ ou o e-mail cadastrado.');
    return identity;
  }
  const n=documentDigits(identity);
  if(!/^[\d.\/\-\s]+$/.test(identity)||![11,14].includes(n.length))throw Error('Informe um CPF ou CNPJ completo, ou o e-mail de acesso.');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(n));
  const hex=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
  return 'loja.'+hex.slice(0,48)+'@documento.tocouchegou.invalid';
}
