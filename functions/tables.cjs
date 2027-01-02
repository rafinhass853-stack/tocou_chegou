const {FieldValue,Timestamp}=require('firebase-admin/firestore');
const {HttpsError}=require('firebase-functions/v2/https');
const {createHash}=require('node:crypto');
const D=require('./domain.cjs');
const M=require('./menu-domain.cjs');
const T=require('./tables-domain.cjs');

// Gestão de mesas do salão presencial. Não mistura com delivery: nenhum
// lançamento aqui cria pedido online nem cobrança Mercado Pago. O módulo é
// plano fixo de R$ 99,90/mês por loja (cobrança da plataforma registrada e
// baixa manual do ADM, sem pagamento automático); o pagamento da conta da
// mesa continua presencial e só fica registrado.
module.exports=({db,ref,now,need,id,op,audit,auth})=>{
  const checked=fn=>{try{return fn()}catch(e){throw new HttpsError('invalid-argument',e instanceof TypeError?'Dados inválidos.':e.message)}};
  const storeOps=fn=>op(['estabelecimento','adm'],fn);
  const floorOps=fn=>op(['estabelecimento','adm','garcom'],fn);
  const adminOps=fn=>op(['adm'],fn);
  const storeIdOf=(a,d)=>a.papel==='adm'?id(d?.estabelecimentoId):a.papel==='garcom'?id(a.estabelecimentoId):a.entidadeId;
  const actorName=a=>a.nome||(a.papel==='adm'?'Administrador':a.papel==='garcom'?'Garçom':'Loja');
  const event=(tipo,a,extra={})=>({tipo,em:Timestamp.now(),autorUid:a.uid,autorNome:actorName(a),autorPapel:a.papel,...extra});
  async function storeInTx(tx,storeId,{requireTables=false,requirePlan=false}={}){
    const store=(await tx.get(ref('estabelecimentos',storeId))).data();
    need(store?.ativo===true,'Estabelecimento indisponível.','permission-denied');
    const config=T.tableConfig(store.mesasConfig||{}),plano=T.tablesPlanState(store.planoMesas||{});
    if(requirePlan)need(plano.ativo,'Gestão de mesas é plano de R$ 99,90/mês e não está ativo para esta loja. Fale com a administração para ativar. Delivery e cardápio seguem normais.','failed-precondition');
    if(requireTables)need(config.ativa,'Gestão de mesas desativada para esta loja. Ative em Mesas → Configuração.','failed-precondition');
    return {store,config,plano};
  }
  const periodKey=(ms=Date.now())=>{const d=new Date(ms-3*3600000);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')};
  // Só o ADM ativa/desativa o plano. Ativar registra a mensalidade de
  // R$ 99,90 em cobrancasPlataforma (mesmo fechamento/baixa manual das
  // taxas de delivery, sem inventar pagamento automático); trial não cobra.
  // ID determinístico por loja+período: reativar/renovar no mesmo mês não
  // duplica a mensalidade daquele período.
  // Projeção enxuta do salão p/ garçom: sem documento completo da loja nem
  // rascunho integral do cardápio (custos, contatos e financeiro fora).
  const obterSalaoGarcom=floorOps(async(a,d)=>{
    const storeId=storeIdOf(a,d);
    const [storeSnap,draftSnap]=await Promise.all([ref('estabelecimentos',storeId).get(),ref('cardapios',storeId).get()]);
    const store=storeSnap.data();need(store?.ativo===true,'Estabelecimento indisponível.','permission-denied');
    const dados=draftSnap.data()?.dados||{};
    const slimItem=i=>({id:i.id,nome:i.nome,categoria:i.categoria||'',descricao:i.descricao||'',precoCentavos:i.precoCentavos,ativo:i.ativo!==false,esgotado:i.esgotado===true,adicionais:(i.adicionais||[]).filter(x=>x.ativo!==false).map(x=>({id:x.id,nome:x.nome,precoCentavos:x.precoCentavos,ativo:true}))});
    return {ok:true,store:{id:storeId,nome:store.nome||'',mesasConfig:T.tableConfig(store.mesasConfig||{}),planoMesas:store.planoMesas||{}},menu:{produtos:(dados.produtos||[]).map(slimItem),combos:(dados.combos||[]).map(slimItem)}};
  });
  const alterarPlanoMesas=adminOps(async(a,d)=>{
    const storeId=id(d.estabelecimentoId);
    return db.runTransaction(async tx=>{
      const store=(await tx.get(ref('estabelecimentos',storeId))).data();
      need(store,'Estabelecimento não encontrado.','not-found');
      const input=checked(()=>T.tablesPlanInput(d,Date.now(),store.planoMesas||{}));
      const periodo=periodKey();
      const cRef=ref('cobrancasPlataforma','plano_mesas_'+storeId+'_'+periodo);
      const charge=input.cobrar?await tx.get(cRef):null;
      const plano={status:input.status,valorCentavos:T.TABLES_PLAN_PRICE_CENTS,vencimentoEm:input.vencimentoMs?Timestamp.fromMillis(input.vencimentoMs):null,atualizadoEm:now(),atualizadoPorUid:a.uid,...(input.acao==='desativar'?{desativadoEm:now()}:{ativadoEm:now()})};
      tx.update(ref('estabelecimentos',storeId),{planoMesas:plano,atualizadoEm:now()});
      let cobrancaId=null;
      if(input.cobrar&&!charge.exists){
        cobrancaId=cRef.id;
        tx.create(cRef,{estabelecimentoId:storeId,estabelecimentoNome:store.nome||'',tipo:'plano_mesas',descricao:'Gestão de mesas — mensalidade fixa',taxaPedidoCentavos:0,taxaEntregaPlataformaCentavos:0,totalCentavos:T.TABLES_PLAN_PRICE_CENTS,periodo,status:'aberta',criadoEm:now(),atualizadoEm:now()});
      }
      audit(tx,a.uid,'plano_mesas_'+input.acao,storeId);
      return {ok:true,status:input.status,valorCentavos:T.TABLES_PLAN_PRICE_CENTS,vencimentoMs:input.vencimentoMs,cobrancaId};
    });
  });
  const totals=(itens,config,aplicar)=>T.billTotals(itens,config.taxaServicoPercentual,aplicar);

  const salvarConfigMesas=storeOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),config=checked(()=>T.tableConfig(d));
    await db.runTransaction(async tx=>{
      await storeInTx(tx,storeId,{requirePlan:true});
      tx.update(ref('estabelecimentos',storeId),{mesasConfig:config,atualizadoEm:now()});
      audit(tx,a.uid,'salvar_config_mesas',storeId);
    });
    return {ok:true,config};
  });

  const salvarMesa=storeOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),data=checked(()=>T.tableData(d));
    // ID determinístico por loja+número: duas mesas com o mesmo número não
    // coexistem nem em corrida; reativar reaproveita o cadastro.
    const mesaId=storeId+'_mesa_'+data.numero,mRef=ref('mesas',mesaId);
    await db.runTransaction(async tx=>{
      const {store}=await storeInTx(tx,storeId,{requirePlan:true});
      const old=(await tx.get(mRef)).data();
      need(!old||old.estabelecimentoId===storeId,'Mesa não autorizada.','permission-denied');
      need(data.ativa||!old?.comandaAtualId,'Feche a comanda antes de desativar a mesa.','failed-precondition');
      const base={estabelecimentoId:storeId,estabelecimentoNome:store.nome,...data,atualizadoEm:now()};
      if(old)tx.update(mRef,base);
      else tx.create(mRef,{...base,status:'livre',comandaAtualId:null,criadoEm:now()});
      audit(tx,a.uid,old?'editar_mesa':'criar_mesa',mesaId);
    });
    return {ok:true,id:mesaId};
  });

  function waiterForm(d){
    const nome=D.clean(d.nome,120),email=D.clean(d.email,254).toLowerCase();
    need(nome.length>=2,'Informe o nome do garçom.');
    need(!email||D.emailValid(email),'E-mail de contato inválido.');
    const celular=D.normalizePhone(d.celular);
    need(celular,'Informe o telefone brasileiro com DDD do garçom — é o login dele no tablet/celular.');
    return {nome,email,celular,celularNorm:celular};
  }
  const waiterKey=phone=>ref('identificadores',createHash('sha256').update('garcom-telefone:'+phone).digest('hex'));
  const cadastrarGarcom=storeOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),data=waiterForm(d),login=D.waiterLoginEmail(data.celular);
    need(D.validPassword(d.senha)&&d.senha!==data.celular&&d.senha!==data.celular.slice(2),'Defina uma senha de 10 a 128 caracteres para o garçom, diferente do telefone.');
    const store=(await ref('estabelecimentos',storeId).get()).data();
    need(store?.ativo===true,'Estabelecimento indisponível.','permission-denied');
    need(T.tablesPlanState(store.planoMesas||{}).ativo,'Gestão de mesas é plano de R$ 99,90/mês e não está ativo para esta loja. Fale com a administração para ativar.','failed-precondition');
    const gRef=db.collection('garcons').doc(),uid='tc_garcom_'+gRef.id;
    try{await auth.createUser({uid,email:login,password:d.senha,displayName:data.nome})}
    catch(ex){if(ex.code==='auth/email-already-exists')throw new HttpsError('already-exists','Este telefone já tem acesso de garçom. Use outro número ou revise o cadastro existente.');throw ex}
    try{
      await db.runTransaction(async tx=>{
        const key=waiterKey(data.celular),keySnap=await tx.get(key);
        need(!keySnap.exists,'Este telefone já é o login de outro garçom.','already-exists');
        tx.set(key,{entidadeId:gRef.id,tipo:'garcom',estabelecimentoId:storeId});
        tx.create(gRef,{estabelecimentoId:storeId,...data,authUid:uid,ativo:true,acessoLogin:'telefone',criadoEm:now(),atualizadoEm:now()});
        tx.create(ref('acessos',uid),{papel:'garcom',entidadeId:gRef.id,estabelecimentoId:storeId,nome:data.nome,email:data.email,loginEmail:login,ativo:true,atualizadoEm:now()});
        audit(tx,a.uid,'cadastrar_garcom',gRef.id);
      });
    }catch(ex){try{await auth.deleteUser(uid)}catch{};throw ex}
    return {ok:true,id:gRef.id};
  });
  const alterarGarcom=storeOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),gRef=ref('garcons',id(d.id));
    const g=(await gRef.get()).data();
    need(g&&g.estabelecimentoId===storeId,'Garçom não autorizado.','permission-denied');
    const storePlan=(await ref('estabelecimentos',storeId).get()).data();
    if(d.ativo!==false)need(T.tablesPlanState(storePlan?.planoMesas||{}).ativo,'Gestão de mesas é plano de R$ 99,90/mês e não está ativo para esta loja. Fale com a administração para ativar.','failed-precondition');
    if(d.dados){
      const data=waiterForm(d.dados);
      if(d.senha)need(D.validPassword(d.senha)&&d.senha!==data.celular&&d.senha!==data.celular.slice(2),'Defina uma senha de 10 a 128 caracteres, diferente do telefone.');
      const phoneChanged=D.normalizePhone(g.celularNorm||g.celular)!==data.celular;
      if(phoneChanged&&g.authUid){
        try{await auth.updateUser(g.authUid,{email:D.waiterLoginEmail(data.celular),emailVerified:false,displayName:data.nome})}
        catch(ex){if(ex.code==='auth/email-already-exists')throw new HttpsError('already-exists','Este telefone já é o login de outro garçom.');throw ex}
      }
      try{
        await db.runTransaction(async tx=>{
          const current=(await tx.get(gRef)).data();
          need(current&&current.estabelecimentoId===storeId,'Garçom não autorizado.','permission-denied');
          const key=waiterKey(data.celular),keySnap=await tx.get(key);
          need(!keySnap.exists||keySnap.data().entidadeId===gRef.id,'Este telefone já é o login de outro garçom.','already-exists');
          const oldPhone=D.normalizePhone(current.celularNorm||current.celular);
          const oldKey=oldPhone&&oldPhone!==data.celular?waiterKey(oldPhone):null;
          const oldSnap=oldKey?await tx.get(oldKey):null;
          tx.set(key,{entidadeId:gRef.id,tipo:'garcom',estabelecimentoId:storeId});
          if(oldSnap?.exists&&oldSnap.data().entidadeId===gRef.id)tx.delete(oldKey);
          tx.update(gRef,{...data,atualizadoEm:now()});
          if(current.authUid)tx.update(ref('acessos',current.authUid),{nome:data.nome,email:data.email,loginEmail:D.waiterLoginEmail(data.celular),atualizadoEm:now()});
          audit(tx,a.uid,'editar_garcom',gRef.id);
        });
      }catch(ex){
        if(phoneChanged&&g.authUid){try{await auth.updateUser(g.authUid,{email:D.waiterLoginEmail(g.celularNorm||g.celular)})}catch{}}
        throw ex;
      }
      if(d.senha){
        need(g.authUid,'Garçom sem acesso vinculado.','failed-precondition');
        await auth.updateUser(g.authUid,{password:d.senha,displayName:data.nome});
        await auth.revokeRefreshTokens(g.authUid);
        await ref('acessos',g.authUid).update({senhaRedefinidaEmSeg:Math.floor(Date.now()/1000),atualizadoEm:now()});
      }
      return {ok:true};
    }
    need(typeof d.ativo==='boolean','Status inválido.');
    await db.runTransaction(async tx=>{
      const current=(await tx.get(gRef)).data();
      need(current&&current.estabelecimentoId===storeId,'Garçom não autorizado.','permission-denied');
      tx.update(gRef,{ativo:d.ativo,atualizadoEm:now()});
      if(current.authUid)tx.update(ref('acessos',current.authUid),{ativo:d.ativo,atualizadoEm:now()});
      audit(tx,a.uid,d.ativo?'reativar_garcom':'suspender_garcom',gRef.id);
    });
    return {ok:true};
  });

  const abrirComandaMesa=floorOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),mesaId=id(d.mesaId),requestId=id(d.requestId);
    const mRef=ref('mesas',mesaId),cRef=ref('comandasMesa',mesaId+'_'+requestId);
    return db.runTransaction(async tx=>{
      const existing=await tx.get(cRef);
      if(existing.exists){need(existing.data().estabelecimentoId===storeId,'Comanda não autorizada.','permission-denied');return {ok:true,id:cRef.id,status:existing.data().status,existente:true}}
      const {store,config}=await storeInTx(tx,storeId,{requireTables:true,requirePlan:true});
      const mesa=(await tx.get(mRef)).data();
      need(mesa&&mesa.estabelecimentoId===storeId,'Mesa não encontrada.','not-found');
      need(mesa.ativa!==false,'Mesa desativada.','failed-precondition');
      need(mesa.status==='livre'&&!mesa.comandaAtualId,'Mesa já ocupada. Abra a comanda atual.','failed-precondition');
      const pessoas=d.pessoas==null||d.pessoas===''?null:Number(d.pessoas);
      need(pessoas==null||(Number.isSafeInteger(pessoas)&&pessoas>=1&&pessoas<=100),'Número de pessoas inválido.');
      const comanda={estabelecimentoId:storeId,estabelecimentoNome:store.nome,mesaId,mesaNumero:mesa.numero,mesaNome:mesa.nome||'',status:'aberta',canal:'mesa_presencial',garcomId:a.papel==='garcom'?a.entidadeId:null,garcomNome:actorName(a),abertaPorUid:a.uid,pessoas,clienteNome:D.clean(d.clienteNome,100),itens:[],...totals([],config,config.taxaServicoPadrao),taxaServicoAplicada:config.taxaServicoPadrao,eventos:[event('aberta',a)],criadoEm:now(),atualizadoEm:now()};
      tx.create(cRef,comanda);
      tx.update(mRef,{status:'ocupada',comandaAtualId:cRef.id,atualizadoEm:now()});
      audit(tx,a.uid,'abrir_comanda_mesa',cRef.id);
      return {ok:true,id:cRef.id,status:'aberta'};
    });
  });

  const lancarItensMesa=floorOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),cRef=ref('comandasMesa',id(d.comandaId)),requestId=id(d.requestId);
    const lRef=ref('pedidosMesa',cRef.id+'_'+requestId);
    return db.runTransaction(async tx=>{
      const existing=await tx.get(lRef);
      if(existing.exists){need(existing.data().estabelecimentoId===storeId,'Lançamento não autorizado.','permission-denied');return {ok:true,id:lRef.id,status:existing.data().status,existente:true}}
      const {store,config}=await storeInTx(tx,storeId,{requireTables:true,requirePlan:true});
      const comanda=(await tx.get(cRef)).data();
      need(comanda&&comanda.estabelecimentoId===storeId,'Comanda não encontrada.','not-found');
      need(comanda.status==='aberta','Comanda não está aberta para novos itens.','failed-precondition');
      const draft=(await tx.get(ref('cardapios',storeId))).data();
      need(draft?.dados,'Cardápio da loja não encontrado. Cadastre o cardápio antes de lançar itens.','failed-precondition');
      const menu=draft.dados,rows=Array.isArray(d.itens)?d.itens:[];
      need(rows.length>=1&&rows.length<=50,'Selecione de 1 a 50 itens para lançar.');
      // Preço sempre do cardápio no servidor (promoções/adicionais inclusos);
      // cada linha vai separada para permitir o mesmo produto com
      // observações/adicionais diferentes na mesma comanda.
      const itens=[];
      for(const row of rows){
        const source=(row?.tipo==='combo'?menu.combos:menu.produtos)?.find(x=>x.id===row?.id);
        need(source&&source.ativo===true&&source.esgotado!==true,'Item indisponível no cardápio: '+(source?.nome||row?.id||''));
        const priced=checked(()=>M.orderItems(menu,[row]));
        itens.push({...priced.itens[0],lancamentoId:lRef.id,status:'novo',garcomNome:actorName(a)});
      }
      const all=[...(comanda.itens||[]),...itens];
      need(all.filter(i=>i.status!=='cancelado').length<=500,'Comanda com itens demais. Feche esta conta e abra outra.','resource-exhausted');
      const subtotalCentavos=itens.reduce((n,i)=>n+i.subtotalCentavos,0);
      tx.create(lRef,{estabelecimentoId:storeId,estabelecimentoNome:store.nome,comandaId:cRef.id,mesaId:comanda.mesaId,mesaNumero:comanda.mesaNumero,status:'novo',canal:'mesa_presencial',garcomId:a.papel==='garcom'?a.entidadeId:null,garcomNome:actorName(a),itens,subtotalCentavos,observacao:D.clean(d.observacao,300),eventos:[event('lancado',a)],criadoEm:now(),atualizadoEm:now()});
      tx.update(cRef,{itens:all,...totals(all,config,comanda.taxaServicoAplicada!==false),eventos:FieldValue.arrayUnion(event('itens_lancados',a,{lancamentoId:lRef.id,quantidade:itens.reduce((n,i)=>n+i.quantidade,0)})),atualizadoEm:now()});
      audit(tx,a.uid,'lancar_itens_mesa',lRef.id);
      return {ok:true,id:lRef.id,status:'novo',subtotalCentavos};
    });
  });

  const atualizarPedidoMesa=floorOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),lRef=ref('pedidosMesa',id(d.id)),status=String(d.status||'');
    need(['preparando','pronto','entregue'].includes(status),'Status inválido.');
    need(a.papel!=='garcom'||status==='entregue','Garçom marca a entrega; preparo/pronto é do painel da loja/cozinha.','permission-denied');
    await db.runTransaction(async tx=>{
      await storeInTx(tx,storeId,{requirePlan:status!=='entregue'});
      const launch=(await tx.get(lRef)).data();
      need(launch&&launch.estabelecimentoId===storeId,'Pedido de mesa não encontrado.','not-found');
      if(launch.status===status)return;
      need(T.canKitchenTransition(launch.status,status),'Transição inválida: '+launch.status+' → '+status+'.','failed-precondition');
      const cRef=ref('comandasMesa',launch.comandaId),comanda=(await tx.get(cRef)).data();
      tx.update(lRef,{status,eventos:FieldValue.arrayUnion(event(status,a)),atualizadoEm:now()});
      if(comanda)tx.update(cRef,{itens:(comanda.itens||[]).map(i=>i.lancamentoId===lRef.id&&i.status!=='cancelado'?{...i,status}:i),atualizadoEm:now()});
      audit(tx,a.uid,'atualizar_pedido_mesa',lRef.id);
    });
    return {ok:true,status};
  });

  // Encerrar o que já está aberto continua possível se o plano vencer no
  // meio do salão (não prender mesa/comanda); abrir/lançar/configurar, não.
  const cancelarLancamentoMesa=storeOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),lRef=ref('pedidosMesa',id(d.id)),motivo=D.clean(d.motivo,300);
    need(motivo.length>=3,'Informe o motivo do cancelamento.');
    await db.runTransaction(async tx=>{
      const {config}=await storeInTx(tx,storeId);
      const launch=(await tx.get(lRef)).data();
      need(launch&&launch.estabelecimentoId===storeId,'Pedido de mesa não encontrado.','not-found');
      need(['novo','preparando'].includes(launch.status),'Só cancela lançamento ainda não pronto/entregue.','failed-precondition');
      const cRef=ref('comandasMesa',launch.comandaId),comanda=(await tx.get(cRef)).data();
      need(comanda&&['aberta','conta'].includes(comanda.status),'Comanda já encerrada.','failed-precondition');
      const itens=(comanda.itens||[]).map(i=>i.lancamentoId===lRef.id?{...i,status:'cancelado'}:i);
      tx.update(lRef,{status:'cancelado',motivoCancelamento:motivo,eventos:FieldValue.arrayUnion(event('cancelado',a,{motivo})),atualizadoEm:now()});
      tx.update(cRef,{itens,...totals(itens,config,comanda.taxaServicoAplicada!==false),eventos:FieldValue.arrayUnion(event('lancamento_cancelado',a,{lancamentoId:lRef.id,motivo})),atualizadoEm:now()});
      audit(tx,a.uid,'cancelar_lancamento_mesa',lRef.id);
    });
    return {ok:true};
  });

  const pedirContaMesa=floorOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),cRef=ref('comandasMesa',id(d.comandaId));
    await db.runTransaction(async tx=>{
      await storeInTx(tx,storeId);
      const comanda=(await tx.get(cRef)).data();
      need(comanda&&comanda.estabelecimentoId===storeId,'Comanda não encontrada.','not-found');
      need(comanda.status==='aberta','Comanda não está aberta.','failed-precondition');
      tx.update(cRef,{status:'conta',contaPedidaEm:now(),eventos:FieldValue.arrayUnion(event('conta_pedida',a)),atualizadoEm:now()});
      tx.update(ref('mesas',comanda.mesaId),{status:'conta',atualizadoEm:now()});
      audit(tx,a.uid,'pedir_conta_mesa',cRef.id);
    });
    return {ok:true,status:'conta'};
  });

  const fecharComandaMesa=storeOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),cRef=ref('comandasMesa',id(d.comandaId));
    return db.runTransaction(async tx=>{
      const {config}=await storeInTx(tx,storeId);
      const comanda=(await tx.get(cRef)).data();
      need(comanda&&comanda.estabelecimentoId===storeId,'Comanda não encontrada.','not-found');
      if(comanda.status==='fechada')return {ok:true,status:'fechada',totalCentavos:comanda.totalCentavos,existente:true};
      need(['aberta','conta'].includes(comanda.status),'Comanda já encerrada.','failed-precondition');
      const close=checked(()=>T.closeData(d,config));
      const bill=totals(comanda.itens||[],config,close.aplicarTaxaServico);
      need(bill.totalCentavos>0,'Comanda sem itens para fechar. Cancele a comanda se a mesa não consumiu.','failed-precondition');
      const pending=await tx.get(db.collection('pedidosMesa').where('comandaId','==',cRef.id).where('status','in',['novo','preparando','pronto']));
      need(pending.empty,'Ainda há item não entregue nesta mesa. Entregue ou cancele antes de fechar.','failed-precondition');
      tx.update(cRef,{status:'fechada',...bill,taxaServicoAplicada:close.aplicarTaxaServico,pessoas:close.pessoas??comanda.pessoas??null,pagamentoPresencial:{forma:close.formaPagamentoPresencial,registradoPorUid:a.uid,registradoPorNome:actorName(a),observacao:close.observacao,canal:'presencial_sem_cobranca_plataforma'},eventos:FieldValue.arrayUnion(event('fechada',a,{formaPagamentoPresencial:close.formaPagamentoPresencial,totalCentavos:bill.totalCentavos})),fechadoEm:now(),atualizadoEm:now()});
      tx.update(ref('mesas',comanda.mesaId),{status:'livre',comandaAtualId:null,atualizadoEm:now()});
      audit(tx,a.uid,'fechar_comanda_mesa',cRef.id);
      return {ok:true,status:'fechada',...bill};
    });
  });

  const cancelarComandaMesa=storeOps(async(a,d)=>{
    const storeId=storeIdOf(a,d),cRef=ref('comandasMesa',id(d.comandaId)),motivo=D.clean(d.motivo,300);
    need(motivo.length>=3,'Informe o motivo do cancelamento.');
    await db.runTransaction(async tx=>{
      await storeInTx(tx,storeId);
      const comanda=(await tx.get(cRef)).data();
      need(comanda&&comanda.estabelecimentoId===storeId,'Comanda não encontrada.','not-found');
      need(['aberta','conta'].includes(comanda.status),'Comanda já encerrada.','failed-precondition');
      const launches=await tx.get(db.collection('pedidosMesa').where('comandaId','==',cRef.id).limit(200));
      need(!launches.docs.some(doc=>doc.data().status==='entregue'),'Comanda com item entregue não pode ser cancelada; feche a conta ou registre o ajuste com a administração.','failed-precondition');
      for(const doc of launches.docs)if(!['entregue','cancelado'].includes(doc.data().status))tx.update(doc.ref,{status:'cancelado',motivoCancelamento:motivo,atualizadoEm:now()});
      tx.update(cRef,{status:'cancelada',motivoCancelamento:motivo,eventos:FieldValue.arrayUnion(event('cancelada',a,{motivo})),fechadoEm:now(),atualizadoEm:now()});
      tx.update(ref('mesas',comanda.mesaId),{status:'livre',comandaAtualId:null,atualizadoEm:now()});
      audit(tx,a.uid,'cancelar_comanda_mesa',cRef.id);
    });
    return {ok:true,status:'cancelada'};
  });

  return {obterSalaoGarcom,alterarPlanoMesas,salvarConfigMesas,salvarMesa,cadastrarGarcom,alterarGarcom,abrirComandaMesa,lancarItensMesa,atualizarPedidoMesa,cancelarLancamentoMesa,pedirContaMesa,fecharComandaMesa,cancelarComandaMesa};
};
