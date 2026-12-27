'use strict';
// Observabilidade das Cloud Functions: log estruturado (JSON) sem payload,
// sem dados pessoais e sem segredos. Erro conhecido (HttpsError) passa com a
// mensagem própria; erro inesperado vira "internal" genérico para o cliente
// e fica registrado no log com código e duração para diagnóstico.
const {HttpsError}=require('firebase-functions/v2/https');

function log(severity,fields){
  try{console.log(JSON.stringify({severity,app:'tocou-chegou',...fields}))}catch{/* log nunca derruba a função */}
}

// Envolve o handler de uma callable: mede duração, registra erro/lentidão
// e sanitiza erro inesperado. Não altera retorno nem regra de negócio.
function guard(fn){
  return async request=>{
    const started=Date.now();
    try{
      const result=await fn(request);
      const ms=Date.now()-started;
      if(ms>5000)log('WARNING',{event:'callable_lenta',ms});
      return result;
    }catch(ex){
      const ms=Date.now()-started;
      if(ex instanceof HttpsError){
        if(ex.code==='internal')log('ERROR',{event:'callable_erro',code:ex.code,ms});
        throw ex;
      }
      log('ERROR',{event:'callable_erro_inesperado',code:ex?.code||ex?.name||'desconhecido',ms});
      throw new HttpsError('internal','Algo deu errado. Tente novamente em instantes.');
    }
  };
}

// onCall com guard embutido: troca o import nos módulos sem tocar handlers.
function guardedOnCall(rawOnCall){
  return (options,fn)=>rawOnCall(options,guard(fn));
}

module.exports={guard,guardedOnCall,log};
