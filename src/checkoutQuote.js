// Regras puras do checkout público: cliente logado não vê cadastro de novo
// e a cotação só dispara com endereço utilizável, uma vez por assinatura.
export const isCustomerAccess=access=>access?.papel==='cliente'&&access?.ativo!==false;
export const shouldShowCustomerRegistration=({producaoAtiva,preview,cadastroClientes,access,sessionLoading})=>producaoAtiva===true&&!preview&&cadastroClientes===true&&!sessionLoading&&!isCustomerAccess(access);
export const deliveryAddressReady=endereco=>String(endereco?.texto||'').trim().length>=8&&String(endereco?.numero||'').trim().length>0;
export const deliveryQuoteSignature=(slug,tipoEntrega,endereco)=>[slug,tipoEntrega,endereco?.texto||'',endereco?.numero||'',endereco?.complemento||'',endereco?.bairro||'',endereco?.cidade||'',endereco?.uf||'',endereco?.cep||'',endereco?.lat??'',endereco?.lng??''].join('|');
