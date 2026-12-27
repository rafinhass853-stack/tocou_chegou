# Cobrança e pagamento online — Tocou, Chegou
- Plataforma: R$ 2,99/pedido + 10% da entrega (editável ADM Configurações). Cobrança nasce ao aceitar pedido; entrega avulsa ao entregar. Extrato/fechamento/baixa em Financeiro; vencimento 7 dias; verificar atrasos pausa loja (cardápio e chamar motoboy bloqueados) até baixa.
- Gateway: Asaas (cartão 2,99%+R$0,49; Pix fixo configurável, padrão R$2,15) vs Mercado Pago (Pix 0,99%, cartão 3,98% D+30) vs PagBank (Pix ~0,99%, cartão 3,99%+R$0,40). Asaas escolhido pelo cartão mais barato e split por walletId sem OAuth por loja.
- Botão ADM Configurações → Pagamento online, desligado por padrão. Taxa gateway repassada por cima (gross-up): líquido Rafael protegido. Split: loja recebe produtos+líquido motoboy; plataforma fica com taxa.
- Para ativar: conta Asaas plataforma + subconta/walletId por loja (definirCarteiraLoja), Secrets ASAAS_API_KEY e ASAAS_WEBHOOK_TOKEN no Firebase, webhook Asaas apontando para webhookAsaas com token, ligar botão.
- App motoboy: push Expo (registrarTokenPush, aviso ao chamar motoboy). APK: workflow manual apk.yml (colar uma vez, Muse sem permissão workflow) ou EAS; trocar extra.eas.projectId pelo real para push.
