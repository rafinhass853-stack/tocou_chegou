// Deployment prerequisite only. Enables API access; does NOT change billing plan/account.
const {GoogleAuth}=require('google-auth-library');
const project='tocouchegou',projectNumber='785146905284';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
  if(process.env.GCLOUD_PROJECT!==project)throw Error('Projeto de implantação inesperado.');
  const auth=new GoogleAuth({scopes:['https://www.googleapis.com/auth/cloud-platform']});
  const client=await auth.getClient();
  const base='https://serviceusage.googleapis.com/v1/';
  const service=base+'projects/'+projectNumber+'/services/cloudbilling.googleapis.com';
  const state=(await client.request({url:service})).data.state;
  if(state!=='ENABLED'){
    const op=(await client.request({url:service+':enable',method:'POST',data:{}})).data;
    if(op.name){
      let done=false;
      for(let i=0;i<24;i++){
        const result=(await client.request({url:base+op.name})).data;
        if(result.error)throw Error('Falha ao habilitar Cloud Billing API: '+result.error.message);
        if(result.done){done=true;break}await delay(5000);
      }
      if(!done)throw Error('A habilitação de Cloud Billing API ainda não terminou. Repita o workflow após propagação.');
    }
  }
  // Verify sufficient access and allow time for API propagation.
  const billing='https://cloudbilling.googleapis.com/v1/projects/'+project+'/billingInfo';
  let info,last;
  for(let i=0;i<24;i++){
    try {info=(await client.request({url:billing})).data;break}
    catch(e){last=e;if(e.response?.status!==403)throw e;await delay(5000)}
  }
  if(!info)throw Error('Cloud Billing API não acessível após a habilitação. Confira permissão da conta de serviço. '+(last?.message||''));
  if(info.billingEnabled!==true)throw Error('O projeto não possui faturamento ativo. Cloud Functions exige um plano compatível; nenhuma configuração de cobrança foi alterada.');
  console.log('Cloud Billing API disponível e faturamento ativo já existente; nenhuma mudança de cobrança realizada.');
}
main().catch(e=>{console.error('Pré-requisito de deploy:',e.message);process.exitCode=1});
