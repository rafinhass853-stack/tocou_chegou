# Estabilização full stack — 2027-01-02

Escopo executado em `~/workspace/tocou_chegou`, sem dinheiro real, sem credenciais e sem editar `.github/workflows`. Rafael autorizou resolver os bloqueios publicáveis e publicar. Identidade, regras aprovadas, plano de mesas de R$ 99,90/mês e delivery somente Mercado Pago foram preservados.

## Antes → depois

| Área | Antes | Depois local |
|---|---|---|
| Dependências | Sem `engines`/`.nvmrc` na raiz/mobile, sem Dependabot; 47 alertas citados sem identidade verificável neste ambiente | Node 22 declarado, `.nvmrc`, Dependabot semanal agrupado. OSV recontou 84 IDs únicos/118 ocorrências nos 3 locks; após atualizar pais e overrides pontuais, **0 ocorrências OSV** nos 3 locks |
| PIN de entrega | 4 dígitos com `Math.random`, legível no pedido, sem trava de tentativas; mobile não enviava PIN | 6 dígitos criptográficos, valor privado + hash em `pedidosFinanceiro` (ADM/servidor), 5 tentativas → bloqueio 15 min, legado 4 dígitos aceito; PWA e Expo enviam PIN |
| Conta de teste | `testeSemAnexos` liberava motoboy sem anexos também em produção | Bypass só em emulador/projeto `demo-*`; checkbox só aparece em dev e servidor ignora em produção |
| Motoboy próprio | CPF/CNH/placa opcionais, sem elegibilidade | CPF válido, CNH categoria A vigente, placa e confirmação de elegibilidade obrigatórios no cadastro/edição, presença e atribuição |
| Garçom | Lia documento completo da loja e rascunho integral do cardápio | Projeção enxuta `obterSalaoGarcom`; rules negam loja/cardápio completos ao garçom |
| Mesas | Hooks após retorno condicional; `requestId` novo a cada clique; plano até 366 dias por uma mensalidade; cancelar comanda com item entregue apagava receita | Hooks antes do retorno; requestId estável por assinatura até sucesso; plano limitado a 31 dias por mensalidade de R$ 99,90; cancelamento bloqueado com item entregue |
| Consultas/custos | Duplicidade lia coleção inteira; buscas sem limite; truncamento silencioso | Consultas direcionadas com `limit`, webhook/pagamentos limitados, `useRecords` expõe `truncated/hasMore` e telas críticas avisam janela cheia |
| Privacidade | Cardápio salvava nome/celular/endereço/histórico em `localStorage` | Não salva mais; chaves legadas são apagadas; só carrinho permanece local |
| Push/sessão | Token não removido no logout; Expo sem canal Android e erro mudo | Logout web/mobile remove token; Expo cria canal, checa permissão e mostra motivo quando push não registra |
| Auditoria/MFA | Coleção existia sem UI; MFA não implementado | Painel ADM carrega últimas 100 ações e estado MFA do ADM. Imposição TOTP **não** ativada: depende de Identity Platform + cadastro dos dois ADMs |
| Financeiro | Mensagem obsoleta sugeria pagar direto ao restaurante | Mensagem corrigida p/ só Mercado Pago; isolamento financeiro mantido |
| Mobile | Sem PIN, `eas.json` só preview, sem versionCode/runtimeVersion | PIN no app, perfil production AAB, versionCode/buildNumber/runtimeVersion. `projectId` EAS continua placeholder |
| Docs | README com plano R$ 129,90, saldo e sem checkout | README reescrito no modelo vigente |

## Arquivos alterados nesta missão

`.github/dependabot.yml`, `.nvmrc`, `README.md`, `docs-estabilizacao-2027-01-02.md`, `firestore.rules`, `functions/domain.cjs`, `functions/domain.test.cjs`, `functions/index.cjs`, `functions/orders.cjs`, `functions/customer.cjs`, `functions/billing.cjs`, `functions/tables.cjs`, `functions/tables-domain.cjs`, `functions/tables-domain.test.cjs`, `mobile/App.js`, `mobile/app.json`, `mobile/eas.json`, `mobile/package.json`, `package.json`, `src/services.js`, `src/pages/PublicMenu.jsx`, `src/pages/Motoboy.jsx`, `src/pages/Orders.jsx`, `src/pages/Registry.jsx`, `src/pages/Mesas.jsx`, `src/pages/Garcom.jsx`, `src/pages/Dashboard.jsx`, `tests/rules.test.mjs`.

A árvore local já estava suja contra o HEAD antigo por snapshots anteriores; não usar `git diff` contra esse HEAD como diff só desta missão e não rodar reset.

## Evidências locais

- `npm test`: **96/96** após as correções (basal da missão: 95/95; +1 teste de PIN/elegibilidade/bypass).
- `npm run build`: verde.
- Sintaxe de todas as Functions (`node --check functions/*.cjs`): verde.
- Expo Android export: verde, bundle gerado em `/tmp/tc-expo-export` (não prova aparelho instalado nem push).
- Integração/regras no emulador: **não rodou neste ambiente** porque não há Java (`java: command not found`). Teste de rules foi atualizado para negar loja/cardápio/financeiro ao garçom, mas precisa rodar no CI/emulador.
- OSV (locks): antes 118 ocorrências/84 IDs únicos (raiz 55, Functions 1, mobile 62; produção raiz 2, Functions 1, mobile 62 classificadas prod, maioria mobile build-time Expo). Depois: **0 ocorrências** nos três locks. Atualizados Firebase JS 13.5.1, firebase-tools 15.40.0 (16 exige Java 25; workflow atual usa Java 21), Vite 8.4.6, plugin-react 6.4.0, rules-unit-testing 6.0.0, firebase-admin 14.7.0, firebase-functions 7.4.1, google-auth-library 11.4.1; overrides pontuais glob/minimatch na raiz e grpc-js/node-forge/postcss/tar/glob/minimatch/image-size no mobile. Sem `audit fix --force`.

Correções adicionais das auditorias de painéis/Functions: estado não vaza entre comandas (`key` + limpar formulário), trava síncrona anti-duplo-clique em `useAction`, login do garçom rotulado telefone, heartbeat pausa com aba oculta, índices compostos versionados, contador de PIN transacional, webhook MP exige segredo + `maxInstances`, callback MP escapa HTML, rate limit antes da cotação paga, cupom liberado no cancelamento/recusa, auditoria em confirmar entrega/entrega concluída/abrir anexo, revogação de refresh token ao suspender, gross-up inclui taxa fixa do Pix, fechamento/atrasos relêem dentro da transação, suspender garçom sem plano ativo permitido e regra de leitura de `reembolsos` ADM/loja.

## Vulnerabilidades e pendências remanescentes

1. **Dependências:** OSV zerado nos locks nesta data; manter Dependabot/CI, pois novos advisories podem surgir e OSV não substitui homologação dos majors atualizados.
2. **MFA ADM:** habilitar Identity Platform/TOTP, cadastrar Rafael e Valter, testar recuperação e só então impor. Não bloquear antes.
3. **App Check/OTP:** ainda não implementados; avaliar custo/atrito antes de impor.
4. **Mercado Pago:** prova com dinheiro real, Payouts/split 1:N comercial, reembolso automático, renovação OAuth e cartão salvo na plataforma.
5. **Push:** EAS `projectId` real, FCM/APNs, ícone/splash, build e teste em aparelho; recibos Expo/`DeviceNotRegistered` ainda não tratados no backend.
6. **Offline mobile:** sem NetInfo/cache persistente/fila de ações; aceitar/coletar sem rede não enfileira.
7. **Paginação histórica:** janelas agora sinalizam truncamento, mas relatórios históricos completos pedem paginação/agregação no servidor.
8. **LGPD/operação:** termos/privacidade, retenção, backup/restauração testados, monitoramento/alertas e homologação em aparelhos reais.
9. **Motoboy de teste atual:** após publicar esta estabilização, conta sem anexos não fica online em produção; completar anexos ou usar homologação.
10. **Achados altos ainda abertos:** ADM sem MFA/recência e sessão persistente; senha definida por quem cadastra sem troca obrigatória; reembolso MP só registrado (sem endpoint de refund/reversão); Payouts com assinatura estática/não ligado no pipeline e `falho` terminal; tokens OAuth das lojas em texto puro sem refresh/revogação; cliente sem OTP com oráculo de enumeração; janela de cobrança duplicada quando `criando` envelhece; mapa da loja expõe localização de motoboys da plataforma; queries operacionais de mesas ainda por janela de 200 (índices versionados, falta query por status/paginação); custo de listeners ADM/loja e contraste/alvos de toque abaixo do ideal.
11. **Motoboys próprios antigos:** sem CPF/CNH/placa/elegibilidade completos, ficam bloqueados para online/atribuição até a loja completar o cadastro.

## DevSecOps — o que Rafael precisa colar/ativar (Muse não edita workflow)

Adicionar ao workflow existente um job **somente relatório** de auditoria, sem bloquear deploy no primeiro ciclo, e depois decidir o gate:

```yaml
  audit-report:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: {node-version: 22, cache: npm}
      - run: npm ci && npm audit --json > audit-root.json || true
      - run: npm ci --prefix functions && npm audit --prefix functions --json > audit-functions.json || true
      - run: npm ci --prefix mobile && npm audit --prefix mobile --json > audit-mobile.json || true
      - uses: actions/upload-artifact@v4
        with: {name: npm-audit, path: 'audit-*.json'}
```

Também: proteger `main` com checks obrigatórios/revisão quando possível, revisar PRs do Dependabot um a um e, quando houver como conferir, fixar Actions por SHA.

## Homologação antes de publicar

1. Rodar integração/regras no CI/emulador com Java 21.
2. Loja de teste: ativar plano mesas/trial/vencimento, abrir comanda, lançar, cozinha, pedir conta, fechar e cancelar com item entregue (deve bloquear).
3. Garçom: login, mesas e lançamento sem acesso a financeiro/loja completa.
4. Motoboy próprio antigo incompleto: confirmar bloqueio e completar cadastro.
5. Pedido delivery: Pix pequeno, webhook/split, PIN novo de 6 dígitos, 5 erros bloqueiam, PIN correto entrega no PWA e no Expo.
6. Logout em aparelho compartilhado não recebe push do usuário anterior.
7. Conferir custo Firestore e logs após publicação.

## Rollback

Se a publicação falhar: reverter o commit do lote no GitHub e deixar o workflow republicar a versão anterior; não apagar coleções/documentos novos (`codigoEntregaPrivado`, hash e tentativas são aditivos e ignorados pela versão antiga, exceto pedidos novos sem PIN legível no documento — nesses, consultar o PIN privado antes do rollback ou manter a função de consulta). Rules do garçom voltam junto com o commit; garçom da versão antiga volta a ler loja/cardápio. Plano de mesas e cobranças já registradas não são apagados no rollback.
