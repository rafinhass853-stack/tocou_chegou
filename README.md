# Tocou, Chegou

Plataforma de delivery e gestão de salão para estabelecimentos, com vitrine pública, cardápio online gratuito, pedidos, motoboys da plataforma, motoboy próprio da loja, cliente único, garçom/cozinha e gestão de mesas.

## Modelo vigente

- **Delivery:** novos pedidos somente com pagamento online pelo **Mercado Pago** (Pix, débito ou crédito online), com split loja/plataforma quando a loja está conectada. Sem dinheiro, Pix direto ao restaurante, cartão na entrega, vale ou Asaas para novos pedidos. Histórico antigo permanece legível.
- **Taxas da plataforma:** R$ 2,99 por pedido + R$ 1 fixo por entrega, editáveis no ADM. Cardápio sem mensalidade e 0% sobre produtos.
- **Entrega própria:** a loja cadastra seu motoboy para monitoramento; ele não vê valores/repasse. Cliente paga a taxa da loja (maior entre mínima e km) + R$ 1 da plataforma.
- **Gestão de mesas:** módulo opcional de **R$ 99,90/mês fixo por loja**, mesas/garçons ilimitados, sem taxa por comanda e sem cobrança Mercado Pago da conta da mesa. Pagamento presencial é apenas registrado pela loja.
- **Sem saldo prévio:** chamar motoboy não exige depósito/recarga. Repasse nasce pendente a debitar da conta Mercado Pago da loja e nunca é marcado pago sem confirmação. Extrato/saldo antigos são histórico legado.
- Lojas cadastradas nascem/ficam inativas até ativação individual pelo ADM.

## Acessos

- ADM: somente `/portalsecretoadm`.
- Loja: somente `/entrar/<slug>`.
- Motoboy: PWA `/motoboy` e app Expo, telefone + senha.
- Cliente: `/cliente`, celular ou CPF + senha; primeiro acesso cria a senha.
- Garçom: `/garcom`, telefone + senha, vinculado a uma loja; não fecha conta nem vê financeiro.
- Sessões são separadas por papel no mesmo navegador. Logout remove o token de push daquele usuário antes de encerrar a sessão.

## Arquitetura

- Web React/Vite/React Router, rotas lazy por painel.
- Firebase Auth, Firestore, Storage (acesso direto negado; escrita por Functions), Cloud Functions Node 22.
- Escrita sensível é do servidor; rules isolam ADM/loja/motoboy/motoboy próprio/cliente/garçom. Rateio financeiro fica em coleções privadas/ADM.
- PIN de entrega novo: 6 dígitos criptográficos, guardado fora do documento legível pela loja/motoboy, com hash, tentativas e bloqueio temporário. PIN legado de 4 dígitos continua aceito na transição.
- Motoboy da plataforma e próprio exigem elegibilidade: CPF válido, CNH categoria A vigente, placa válida e verificação registrada; plataforma também exige os 4 anexos. Bypass de anexos só funciona em emulador/projeto demo.
- Garçom recebe projeção enxuta do salão/cardápio via `obterSalaoGarcom`; não lê documento completo da loja nem rascunho integral.
- Mobile Expo/React Native: ofertas, entrega, PIN, presença/GPS opcional em primeiro plano e push Expo quando houver `projectId` EAS real e credenciais FCM/APNs.

## Rodar e validar localmente

Use Node 22 (`.nvmrc`) e Java 21 para emuladores.

```sh
npm ci
npm ci --prefix functions
npm ci --prefix mobile
npm test
npm run build
npm run test:integration
cd mobile && npx expo export --platform android
```

Não rode `npm audit fix --force`. Dependabot está configurado para web, Functions, mobile e GitHub Actions; correções de dependência exigem revisão, testes e confirmação antes de merge/deploy.

## Publicação

Push na `main` dispara o workflow existente, que testa, builda, exporta o bundle Android e publica backend/rules/Hosting. Muse não edita workflows nem publica Functions diretamente. Segredos ficam no GitHub Secrets/Secret Manager, nunca no chat nem no repositório. Publicação consequente exige confirmação explícita e conferência de CI/deploy verdes.

## Pendências externas conhecidas

- Prova ponta a ponta com dinheiro real em loja de teste: Pix/cartão, webhook, split, aceite só após pago, chamada de motoboy, PIN/foto e repasse pendente.
- Mercado Pago Payouts/split 1:N depende de liberação comercial; reembolso automático pela API ainda não implementado.
- MFA/TOTP ADM depende de Identity Platform e cadastro dos dois ADMs antes de qualquer imposição.
- Push mobile depende de projeto EAS real, FCM/APNs e teste em aparelho; push web depende de teste real com a chave VAPID já configurada.
- App Check, OTP de celular, backup/restauração testados, termos/privacidade LGPD e homologação em aparelhos reais.
- Os 47 alertas de dependência citados em auditoria anterior precisam ser recontados onde houver acesso ao registry (CI/Dependabot/OSV); não tratar como corrigidos sem essa evidência.

Detalhes da estabilização local de 2027-01-02: `docs-estabilizacao-2027-01-02.md`.
