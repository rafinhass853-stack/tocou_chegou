# Estabilização para produção — Tocou, Chegou

Refatoração sem mudar cadastros, cardápios, layout, modelo de negócio nem
estrutura de dados. Só robustez, observabilidade e desempenho de carga.

## O que entrou

- **Functions protegidas** (`functions/observability.cjs`): toda callable
  passa por `guard` — log estruturado JSON sem payload/dados pessoais,
  alerta de lentidão (>5 s), erro conhecido preservado e erro inesperado
  sanitizado como `internal` genérico. Webhooks registram `webhook_erro`.
- **Saúde pública**: `GET https://us-central1-tocouchegou.cloudfunctions.net/saude`
  responde `{ok:true,...}` sem dados — usar em monitoramento externo.
- **Code-splitting**: telas internas (ADM/loja/cliente) carregam sob
  demanda; bundle inicial caiu de ~199 kB para ~80 kB (gzip 57→26 kB).
  Vitrine, cardápio e PWA do motoboy continuam imediatos.
- **Cache correto no Hosting**: `/assets/**` imutável por 1 ano;
  `index.html`, service workers e manifest com `no-cache` (atualização
  chega na hora, sem usuário preso em versão velha).
- **Erros globais no navegador** registrados no console; ErrorBoundary
  existente mantido.
- **Testes**: 30 unitários (2 novos do guard) + integração no CI.

## Conferência rápida em produção

1. Site e rotas respondem 200; `/saude` responde `ok:true`.
2. CI/deploy do commit verdes no GitHub Actions.
3. Logs: Firebase Console → Functions → Logs, filtrar `callable_erro`,
   `callable_lenta`, `webhook_erro`.

## Pendências nomeadas (não mexidas de propósito)

- Dependências com major nova disponível (firebase 11→13, vite 6→8,
  firebase-admin 13→14, firebase-functions 6→7): atualizar em lote
  próprio com testes, nunca junto de estabilização.
- `npm audit` bloqueado pela política do registro neste ambiente:
  rodar no CI/GitHub (Dependabot) antes de escalar.
- Push web depende da chave VAPID no build (código pronto).
- Split Mercado Pago e Payouts: validar em teste real pequeno.
